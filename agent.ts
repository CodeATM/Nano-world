/**
 * agent.ts — A person.
 *
 * A person is deliberately minimal: id, position, and the four body stats
 * (age, health, hunger, energy). No memories, no relationships, no
 * personality — Phase 2 concerns. We want to prove the basic loop works
 * before making people complicated.
 *
 * Decision-making is a short chain of simple rules ("perceive -> decide"):
 *
 *   If hungry enough AND food is here  -> stay and eat
 *   If very hungry AND food is near    -> walk toward it
 *   If low on energy                   -> rest
 *   Otherwise                          -> wander
 *
 * The person does NOT know the whole world. It can only see food within
 * `viewRadius`. This limited perception is what creates the interesting
 * behavior: people starve not because food doesn't exist, but because they
 * cannot see it from where they are.
 */

import type { Config } from "./config.ts";
import { shuffled, uniform, choice } from "./rng.ts";
import type { RNG } from "./rng.ts";
import type { World } from "./world.ts";
import type { ResourceNode, ResourceType } from "./resource.ts";
import { randomTraits } from "./traits.ts";
import type { Traits } from "./traits.ts";
import type { Memory } from "./memory.ts";
import type { Relationship } from "./relationships.ts";
import type { SkillKey } from "./skills.ts";
import { zeroSkills } from "./skills.ts";
import { freshVocabulary } from "./language.ts";
import type { DiseaseState } from "./disease.ts";
import { gatherMultiplier, harvestMultiplier, storedFoodMultiplier } from "./knowledge.ts";

/** A movement decision: change in x/y, or null = stay in place. */
export type Move = { dx: number; dy: number } | null;

/**
 * A single action turn, returned so the simulation can count food eaten,
 * log resource events and feed statistics. Everything the simulation needs
 * to observe is reported here — the agent never touches the sim directly.
 */
export interface ActionResult {
  moved: boolean;
  ate: boolean;
  /** A material node this agent gathered from this tick (if any). */
  gathered: { type: ResourceType; amount: number; nodeId: number } | null;
  /** A node this agent perceived and decided to gather for the first time. */
  discovered: { type: ResourceType; nodeId: number } | null;
}

/** The resource types a person can carry. Food included (for trade). */
export const INVENTORY_TYPES: ResourceType[] = ["food", "wood", "stone"];

export class Agent {
  readonly id: number;
  x: number;
  y: number;
  alive = true;
  /** True while the person is sick. Affects health and can be recovered. */
  sick = false;
  /** Age in years (fractional; advances with simulation time). */
  age: number;
  /** 0 = dead threshold, 100 = perfect. Drops with hunger, sickness, age. */
  health: number;
  /** 0 = starving, 100 = full. Rises over time, drops when eating. */
  hunger: number;
  /** 0 = exhausted, 100 = full. Drops with movement, recovers when resting. */
  energy: number;
  /** True when the person chose to rest this tick (used by rules for energy). */
  resting = false;

  /** Biological sex, assigned at birth. */
  sex: "male" | "female";
  /** Direct references to both parents (persist even after they die). */
  parents: Agent[] = [];
  /** Direct references to children. */
  children: Agent[] = [];
  /** Current partner, if any. A widow/er keeps the reference to the deceased. */
  partner: Agent | null = null;
  /** Inheritable trait modifiers. */
  traits: Traits;
  /** Bounded list of dated memories. */
  memories: Memory[] = [];
  /** Directed relationships: this agent's feelings toward others. */
  relationships: Relationship[] = [];
  /** Which generation this person belongs to (starters = 1). */
  generation = 1;
  /** Day this person was born (0 for the founding population). */
  birthDay = 0;

  // ---- Phase 3: resources / migration --------------------------------------

  /** Generic inventory: resource type -> carried quantity (fractional). */
  inventory = new Map<ResourceType, number>();
  /** Destination the person decided to migrate to, if currently migrating. */
  migrationTarget: { x: number; y: number } | null = null;
  /** Id of the resource node this person is currently gathering (if any). */
  gatherTargetId: number | null = null;
  /** Resource nodes this person has already perceived (for discovery events). */
  discoveredNodes = new Set<number>();
  /** Resource amounts gathered today (reset daily, used for events/stats). */
  gatheredToday: Partial<Record<ResourceType, number>> = {};
  /** How many trades this person has completed with each other person. */
  tradeCounts = new Map<number, number>();

  // ---- Phase 4: groups / trust --------------------------------------------
  /** Id of the group this person belongs to (null = independent). */
  groupId: number | null = null;
  /** Trust toward others (0..100), slower-moving than relationships. */
  trust = new Map<number, number>();
  /** Emergent influence in the community (0..100). */
  influence = 0;
  /** A running score of the outcomes of decisions this person pushed for. */
  leadershipScore = 0;
  /** How many successful group actions this person has led/participated in. */
  groupAchievements = 0;

  // ---- Phase 5: knowledge / skills / language ------------------------------
  /** Knowledge concepts this person holds (Set of concept ids). */
  knowledge = new Set<string>();
  /** Technologies this person can reproduce (Set of technology ids). */
  technologies = new Set<string>();
  /** Skill levels per domain (0..100), grown by practice. */
  skills: Record<SkillKey, number> = zeroSkills();
  /** Domains practised today (count of practice events), reset daily. */
  dailyPractice: Partial<Record<SkillKey, number>> = {};
  /** Ids of languages this person speaks. */
  languages = new Set<number>();
  /** Personal vocabulary: concept -> symbol. */
  vocabulary: Map<string, string>;

  // ---- Phase 6: disease ------------------------------------------------------
  /** The disease currently infecting this person, if any. */
  disease: DiseaseState | null = null;
  /** Disease ids this person has survived and is immune to. */
  immunities = new Set<string>();

  // ---- Phase 7-9: society / economy -------------------------------------------
  /** Id of the political entity this person belongs to (null = independent). */
  polityId: number | null = null;
  /** Id of the civilization this person belongs to (null = none). */
  civilizationId: number | null = null;
  /** Id of the culture this person carries (null = none yet). */
  cultureId: number | null = null;
  /** Id of the belief system this person follows (null = none). */
  beliefId: number | null = null;
  /** Emergent social class label (derived from real wealth/skill/influence). */
  socialClass = "commoner";
  /** Numeric wealth (value of carried resources + savings), economy score. */
  wealth = 0;
  /** Numeric property: owned land/buildings/stores (inheritable). */
  property = 0;
  /** 0..100 — accumulated schooling, apprenticeship and teaching. */
  education = 0;
  /** Currency units saved (Phase 9 banking), if a currency exists. */
  savings = 0;
  /** Outstanding debt in currency units (owed to lenders). */
  debt = 0;
  /** Scientific findings this person knows (Set of finding ids). */
  science = new Set<string>();
  /** Id of the dynasty (wealthy lineage) this person belongs to, if any. */
  dynastyId: number | null = null;

  constructor(id: number, x: number, y: number, config: Config, rng: RNG) {
    this.id = id;
    this.x = x;
    this.y = y;
    this.age = uniform(rng, 18, 40);
    this.health = uniform(rng, 90, 100);
    this.hunger = uniform(rng, 20, 70);
    this.energy = uniform(rng, 50, 100);
    this.sex = choice(rng, ["male", "female"]);
    this.traits = randomTraits(config, rng);
    this.vocabulary = freshVocabulary(rng);
  }

  /**
   * Factory for newborns: age 0, fresh body stats, inherited traits,
   * assigned to the given generation. Starting stats come from the seeded
   * rng so even a baby's body is reproducible.
   */
  static newborn(
    id: number,
    x: number,
    y: number,
    config: Config,
    rng: RNG,
    generation: number,
    traits: Traits,
  ): Agent {
    const baby = new Agent(id, x, y, config, rng);
    baby.age = 0;
    baby.health = uniform(rng, 80, 95);
    baby.hunger = uniform(rng, 20, 50);
    baby.energy = uniform(rng, 60, 100);
    baby.generation = generation;
    baby.traits = traits;
    return baby;
  }

  // ---- Life stages ----------------------------------------------------------

  isChild(config: Config): boolean {
    return this.age < config.adultAge;
  }

  isAdult(config: Config): boolean {
    return this.age >= config.adultAge;
  }

  isElder(config: Config): boolean {
    return this.age >= config.elderAge;
  }

  ageStage(config: Config): "child" | "adult" | "elder" {
    if (this.isChild(config)) return "child";
    if (this.isElder(config)) return "elder";
    return "adult";
  }

  /** The nearest living parent, or null if none is alive. Used by children. */
  nearestLivingParent(): Agent | null {
    let best: Agent | null = null;
    let bestDist = Infinity;
    for (const parent of this.parents) {
      if (!parent.alive) continue;
      const d = Math.abs(parent.x - this.x) + Math.abs(parent.y - this.y);
      if (d < bestDist) {
        bestDist = d;
        best = parent;
      }
    }
    return best;
  }

  /**
   * One action turn: decide what to do, move if needed, then gather, harvest
   * and eat if possible. Returns what happened so the simulation can count
   * meals and emit resource events.
   */
  act(world: World, config: Config, rng: RNG): ActionResult {
    const move = this.decideMove(world, config, rng);
    let moved = false;
    if (move) {
      // Defense-in-depth: never commit a move that would leave the world or
      // hold a non-finite coordinate, even if decideMove's validation regressed.
      const nx = this.x + move.dx;
      const ny = this.y + move.dy;
      if (world.walkable(nx, ny) && Number.isFinite(nx) && Number.isFinite(ny)) {
        this.x = nx;
        this.y = ny;
        moved = true;
      }
    }
    const discovered = this.discoverTarget(world, config);
    const gathered = this.gather(world, config);
    this.harvest(world, config);
    const ate = this.eat(world, config);
    return { moved, ate, gathered, discovered };
  }

  // ---- Inventory -----------------------------------------------------------

  /** How much of a resource this person currently carries. */
  resourceCount(type: ResourceType): number {
    return this.inventory.get(type) ?? 0;
  }

  /** Adds to the inventory, clamped to the per-type capacity. Returns added. */
  addResource(type: ResourceType, amount: number, config: Config): number {
    const current = this.resourceCount(type);
    const space = Math.max(0, config.inventoryCapacityPerType - current);
    const added = Math.max(0, Math.min(amount, space));
    if (added > 0) this.inventory.set(type, current + added);
    return added;
  }

  /** Removes up to `amount` from the inventory. Returns how much was removed. */
  removeResource(type: ResourceType, amount: number): number {
    const current = this.resourceCount(type);
    const removed = Math.max(0, Math.min(amount, current));
    const next = current - removed;
    if (next <= 0) this.inventory.delete(type);
    else this.inventory.set(type, next);
    return removed;
  }

  /** True if the person can carry more of a resource type. */
  hasCapacity(type: ResourceType, config: Config): boolean {
    return this.resourceCount(type) < config.inventoryCapacityPerType;
  }

  /** Total units carried across all resource types. */
  totalCarried(): number {
    let total = 0;
    for (const [, qty] of this.inventory) total += qty;
    return total;
  }

  /** Living close family that influences migration (partner, young children, parents). */
  familyCenter(): { x: number; y: number; count: number } {
    const members: Agent[] = [];
    if (this.partner && this.partner.alive) members.push(this.partner);
    for (const child of this.children) if (child.alive && child.age < 14) members.push(child);
    for (const parent of this.parents) if (parent.alive) members.push(parent);
    if (members.length === 0) return { x: this.x, y: this.y, count: 0 };
    let sx = 0;
    let sy = 0;
    for (const m of members) {
      sx += m.x;
      sy += m.y;
    }
    return { x: sx / members.length, y: sy / members.length, count: members.length };
  }

  /**
   * The decision chain. Sets `resting` so the rules know whether this tick
   * should burn energy (moving) or restore it (resting).
   *
   * Priority: survive (eat/seek food) > rest > children follow family >
   * migrate (long-term goal) > gather resources > wander.
   */
  decideMove(world: World, config: Config, rng: RNG): Move {
    this.resting = false;

    // Hungry and food right underfoot? Stay and eat (from inventory or ground).
    if (this.hunger >= config.hungerEatThreshold && world.foodAt(this.x, this.y) > 0) {
      return null;
    }

    // Very hungry? Walk toward the nearest visible food.
    if (this.hunger >= config.hungerSevere) {
      const target = this.findNearestFood(world, config);
      if (target) return this.stepToward(target.x, target.y, world, config, rng);
    }

    // Low on energy? Rest in place. Children especially: chasing a moving
    // parent forever would drain them to death, so exhaustion always wins.
    if (this.energy <= config.energyLow) {
      this.resting = true;
      return null;
    }

    // Children depend on adults: stay close to a living parent. This single
    // rule is what creates family clusters in the world. The parent leads
    // the way to food, so the child follows and otherwise rests.
    if (this.age < config.adultAge) {
      const parent = this.nearestLivingParent();
      if (parent) {
        const d = Math.abs(parent.x - this.x) + Math.abs(parent.y - this.y);
        if (d > config.childFollowRange) {
          return this.stepToward(parent.x, parent.y, world, config, rng);
        }
        if (this.hunger >= config.hungerSevere) {
          return this.chooseRandomMove(world, rng); // starving: search, don't wait
        }
        this.resting = true; // staying with the family counts as rest
        return null; // close enough: stay near the family
      }
    }

    // Migrating (decided in the daily phase)? Walk toward the destination.
    // Survival still comes first, so a starving traveller stops to eat.
    if (this.migrationTarget) {
      const target = this.migrationTarget;
      const d = Math.abs(target.x - this.x) + Math.abs(target.y - this.y);
      if (d <= config.gatherRange) {
        this.migrationTarget = null; // arrived: settle temporarily
        this.gatherTargetId = null;
        return this.chooseRandomMove(world, rng);
      }
      return this.stepToward(target.x, target.y, world, config, rng);
    }

    // Gathering resources (Phase 3). Only when not hungry and able to carry.
    if (config.gatheringEnabled === 1 && this.hunger < config.hungerEatThreshold) {
      // Harvest surplus food underfoot into the inventory when full of food.
      if (
        this.resourceCount("food") < config.foodTargetStock &&
        world.foodAt(this.x, this.y) > 0
      ) {
        return null; // stay and harvest
      }
      const node = this.currentGatherNode(world, config);
      if (node) {
        const d = Math.abs(node.x - this.x) + Math.abs(node.y - this.y);
        if (d <= config.gatherRange) return null; // in range: gather
        return this.stepToward(node.x, node.y, world, config, rng);
      }
    }

    // Otherwise: wander.
    return this.chooseRandomMove(world, rng);
  }

  /**
   * The material node this person is working, picking a new one if the
   * previous was depleted or out of scan range.
   */
  currentGatherNode(world: World, config: Config): ResourceNode | null {
    if (this.gatherTargetId !== null) {
      const node = world.getResource(this.gatherTargetId);
      if (node && node.quantity > 0 && this.hasCapacity(node.type, config)) {
        return node;
      }
      this.gatherTargetId = null;
    }
    const node = world.nearestResource(this.x, this.y, config.gatherScanRange);
    if (node && this.hasCapacity(node.type, config)) {
      this.gatherTargetId = node.id;
    } else {
      this.gatherTargetId = null;
    }
    return node;
  }

  /** True when this person is ready to gather from a node right now. */
  private readyToGather(world: World, config: Config): ResourceNode | null {
    if (config.gatheringEnabled !== 1 || this.hunger >= config.hungerEatThreshold) return null;
    const node = this.currentGatherNode(world, config);
    if (!node) return null;
    const d = Math.abs(node.x - this.x) + Math.abs(node.y - this.y);
    return d <= config.gatherRange ? node : null;
  }

  /**
   * Scans every cell within `viewRadius` (Manhattan distance) and returns the
   * closest food cell. Returns null if the person can see no food.
   */
  findNearestFood(world: World, config: Config): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null;
    let bestDist = Infinity;
    for (let y = Math.max(0, this.y - config.viewRadius); y <= Math.min(world.height - 1, this.y + config.viewRadius); y++) {
      for (let x = Math.max(0, this.x - config.viewRadius); x <= Math.min(world.width - 1, this.x + config.viewRadius); x++) {
        if (world.foodAt(x, y) > 0) {
          const d = Math.abs(x - this.x) + Math.abs(y - this.y);
          if (d < bestDist) {
            bestDist = d;
            best = { x, y };
          }
        }
      }
    }
    return best;
  }

  /**
   * Takes one step that gets closer to (tx, ty), preferring the axis with
   * the larger gap. Never steps into water. If both axes are blocked it
   * falls back to wandering.
   */
  stepToward(tx: number, ty: number, world: World, config: Config, rng: RNG): Move {
    const options: { dx: number; dy: number }[] = [];
    if (tx > this.x) options.push({ dx: 1, dy: 0 });
    if (tx < this.x) options.push({ dx: -1, dy: 0 });
    if (ty > this.y) options.push({ dx: 0, dy: 1 });
    if (ty < this.y) options.push({ dx: 0, dy: -1 });
    for (const { dx, dy } of shuffled(rng, options)) {
      if (world.walkable(this.x + dx, this.y + dy)) return { dx, dy };
    }
    return this.chooseRandomMove(world, rng);
  }

  /** One random step onto a neighbouring land cell, or null if fully boxed in. */
  chooseRandomMove(world: World, rng: RNG): Move {
    const options = shuffled(rng, [
      { dx: 1, dy: 0 },
      { dx: -1, dy: 0 },
      { dx: 0, dy: 1 },
      { dx: 0, dy: -1 },
    ]);
    for (const { dx, dy } of options) {
      if (world.walkable(this.x + dx, this.y + dy)) return { dx, dy };
    }
    return null;
  }

  /**
   * Eats if hungry enough: stored food first, then food on the ground.
   * Removes food from the inventory or world and reduces hunger.
   * Returns true if a meal was eaten.
   */
  eat(world: World, config: Config): boolean {
    if (this.hunger < config.hungerEatThreshold) return false;

    // Stored food (carried/gathered/traded) is consumed before ground food.
    const fromStored = this.removeResource("food", config.foodPerMeal);
    if (fromStored > 0) {
      this.hunger = Math.max(0, this.hunger - fromStored * config.hungerReductionPerMeal * storedFoodMultiplier(this));
      return true;
    }

    const eaten = world.eatFoodAt(this.x, this.y, config.foodPerMeal);
    if (eaten <= 0) return false;
    this.hunger = Math.max(0, this.hunger - eaten * config.hungerReductionPerMeal);
    return true;
  }

  /**
   * Reports the resource node this person has just decided to work, so the
   * simulation can log a "resource discovered" event the first time. Pure
   * read — no randomness, no state change.
   */
  discoverTarget(world: World, config: Config): { type: ResourceType; nodeId: number } | null {
    if (config.gatheringEnabled !== 1 || this.hunger >= config.hungerEatThreshold) return null;
    const node = this.currentGatherNode(world, config);
    if (!node) return null;
    if (this.discoveredNodes.has(node.id)) return null;
    this.discoveredNodes.add(node.id);
    return { type: node.type, nodeId: node.id };
  }

  /**
   * Gathers from the current material node if the person is standing in
   * range and not hungry. Progress is fractional per tick. Returns the
   * gathered amount so the simulation can log and count it.
   */
  gather(world: World, config: Config): { type: ResourceType; amount: number; nodeId: number } | null {
    const node = this.readyToGather(world, config);
    if (!node) return null;
    const perTick = (config.gatherRatePerDay * gatherMultiplier(this)) / config.ticksPerDay;
    const taken = world.gatherResource(node, perTick);
    if (taken <= 0) return null;
    const added = this.addResource(node.type, taken, config);
    if (added > 0) {
      this.gatheredToday[node.type] = (this.gatheredToday[node.type] ?? 0) + added;
      this.dailyPractice.gathering = (this.dailyPractice.gathering ?? 0) + 1;
    }
    return { type: node.type, amount: added, nodeId: node.id };
  }

  /**
   * Harvests ground food into the inventory when the person is not hungry.
   * This is how food becomes a carried, tradable resource instead of
   * something that must always be eaten on the spot. Returns units stored.
   */
  harvest(world: World, config: Config): number {
    if (config.gatheringEnabled !== 1 || this.hunger >= config.hungerEatThreshold) return 0;
    if (this.resourceCount("food") >= config.foodTargetStock) return 0;
    const onGround = world.foodAt(this.x, this.y);
    if (onGround <= 0) return 0;
    const taken = world.eatFoodAt(this.x, this.y, config.foodPerMeal * harvestMultiplier(this));
    if (taken <= 0) return 0;
    const added = this.addResource("food", taken, config);
    if (added > 0) {
      this.gatheredToday.food = (this.gatheredToday.food ?? 0) + added;
      this.dailyPractice.farming = (this.dailyPractice.farming ?? 0) + 1;
    }
    return added;
  }

  /** Short human-readable description, used in events, stats and the CLI. */
  describe(): string {
    return `Agent #${this.id} (${this.x},${this.y})`;
  }
}

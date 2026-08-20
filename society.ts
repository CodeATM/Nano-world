/**
 * society.ts — The daily social phase.
 *
 * Once per day, after the last tick, the living population does social
 * things. This is where relationships, partnerships and children come from:
 *
 *   1. interactions   nearby people talk/greet/help each other
 *                      -> relationship strength grows, both remember it
 *   2. partnerships   compatible singles with a strong bond become partners
 *   3. reproduction   healthy partner pairs may have a child
 *   4. decay          all relationships weaken a little with time
 *
 * Everything is deterministic: agents are processed in id order and all
 * randomness comes from the shared seeded rng. A simple spatial index
 * (cell buckets) keeps "who is nearby?" cheap instead of scanning every
 * pair every day.
 *
 * This module imports Simulation as a *type only*, so there is no circular
 * dependency at runtime: simulation.ts owns the loop, society.ts owns the
 * social rules.
 */

import type { Simulation } from "./simulation.ts";
import { chance, choice } from "./rng.ts";
import {
  getRelationship,
  setRelationship,
  adjustRelationship,
  relationshipStrength,
  decayRelationships,
} from "./relationships.ts";
import { remember } from "./memory.ts";
import { adjustTrust } from "./trust.ts";
import { languageExchange, languageSpread } from "./language.ts";
import type { Agent } from "./agent.ts";
import type { ResourceType } from "./resource.ts";
import { RESOURCE_TYPES } from "./resource.ts";

type InteractionType = "greet" | "talk" | "spend_time" | "help";

/** Relative likelihood of each interaction kind (help is rarest and strongest). */
const INTERACTION_WEIGHTS: [InteractionType, number][] = [
  ["greet", 3],
  ["talk", 3],
  ["spend_time", 2],
  ["help", 1],
];

/** Runs the whole daily social phase. Called once per day by the simulation. */
export function dailySocialPhase(sim: Simulation): void {
  const index = buildIndex(sim);
  interactions(sim, index);
  partnerships(sim, index);
  reproduction(sim);
  for (const agent of sim.agents) {
    if (agent.alive) decayRelationships(agent, sim.config);
  }
}

/**
 * The daily trade phase (Phase 3). Nearby people who both have a surplus of
 * something the other needs exchange it directly. No money — both sides
 * must believe they benefit. Each person trades at most once per day.
 */
export function dailyTrade(sim: Simulation): void {
  const { config } = sim;
  if (config.tradeEnabled !== 1) return;
  const index = buildIndex(sim, config.tradeRange);
  const tradedToday = new Set<number>();
  const population = sim.agents.filter((a) => a.alive);
  for (const agent of population) {
    if (tradedToday.has(agent.id)) continue;
    const partners = findNearbyWithin(sim, agent, index, config.tradeRange).filter(
      (other) => !tradedToday.has(other.id),
    );
    partners.sort((a, b) => a.id - b.id);
    for (const partner of partners) {
      if (tryTrade(sim, agent, partner)) {
        tradedToday.add(agent.id);
        tradedToday.add(partner.id);
        break;
      }
    }
  }
}

/**
 * Attempts a single trade between `a` (who gives `give` and wants `want`)
 * and `b`. Returns true if a trade actually happened.
 */
export function tryTrade(sim: Simulation, a: Agent, b: Agent): boolean {
  const { config } = sim;
  if (!config.tradeEnabled || !a.alive || !b.alive) return false;

  for (const give of RESOURCE_TYPES) {
    const surplusA = surplusOf(a, give, config);
    if (surplusA <= 0) continue;
    for (const want of RESOURCE_TYPES) {
      if (give === want) continue;
      const needA = needOf(a, want, sim);
      const needB = needOf(b, give, sim);
      const surplusB = surplusOf(b, want, config);
      if (needA <= 0 || needB <= 0 || surplusB <= 0) continue;

      // A gives `give`, wants `want`; B does the opposite.
      const amount = Math.max(1, Math.min(config.tradeMaxAmount, surplusA, surplusB, needA, needB));
      const benefitA = needOf(a, want, sim) * amount;
      const benefitB = needOf(b, give, sim) * amount;
      const cost = amount * 0.05; // giving up surplus costs almost nothing
      if (benefitA <= cost || benefitB <= cost) continue;

      // Both believe they benefit — exchange.
      const removedA = a.removeResource(give, amount);
      const removedB = b.removeResource(want, amount);
      const gotA = a.addResource(want, removedB, config);
      const gotB = b.addResource(give, removedA, config);

      recordTrade(sim, a, b, give, want, gotA, gotB);
      return true;
    }
  }
  return false;
}

/** How badly this person needs a resource right now (0..1, scaled by units). */
function needOf(agent: Agent, type: ResourceType, sim: Simulation): number {
  const { config, world } = sim;
  if (type === "food") {
    if (agent.hunger >= config.hungerSevere) return 1;
    const stock = agent.resourceCount("food");
    if (stock < config.foodTargetStock) return Math.max(0, (config.foodTargetStock - stock) / config.foodTargetStock);
    return 0;
  }
  const stock = agent.resourceCount(type);
  const base = stock < config.resourceTargetStock
    ? Math.max(0, (config.resourceTargetStock - stock) / config.resourceTargetStock)
    : 0;
  if (base <= 0) return 0;
  // Scarcity boost: as the world runs out of a material, it becomes more
  // valuable, which is exactly what makes depleted worlds trade harder.
  const initial = type === "wood" ? config.woodAmount : config.stoneAmount;
  if (initial > 0) {
    const remaining = world.totalResource(type);
    const scarcity = 1 - Math.min(1, remaining / initial);
    return Math.min(1, base + scarcity * config.tradeScarcityBoost);
  }
  return base;
}

/** How much of a resource this person has above what they want to keep. */
function surplusOf(agent: Agent, type: ResourceType, config: Simulation["config"]): number {
  const target = type === "food" ? config.foodTargetStock : config.resourceTargetStock;
  return Math.max(0, agent.resourceCount(type) - target);
}

/** Records the trade: counters, event, memory and a small relationship gain. */
function recordTrade(
  sim: Simulation,
  a: Agent,
  b: Agent,
  give: ResourceType,
  want: ResourceType,
  gotA: number,
  gotB: number,
): void {
  sim.tradeCount++;
  sim.tradesToday++;
  sim.resourcesTraded[give] = (sim.resourcesTraded[give] ?? 0) + gotB;
  sim.resourcesTraded[want] = (sim.resourcesTraded[want] ?? 0) + gotA;

  a.tradeCounts.set(b.id, (a.tradeCounts.get(b.id) ?? 0) + 1);
  b.tradeCounts.set(a.id, (b.tradeCounts.get(a.id) ?? 0) + 1);
  sim.tradingPairs.add(a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`);

  const strength = sim.config.tradeRelationshipGrowth;
  if (!getRelationship(a, b.id)) setRelationship(a, b.id, "friend", 10);
  if (!getRelationship(b, a.id)) setRelationship(b, a.id, "friend", 10);
  adjustRelationship(a, b.id, strength);
  adjustRelationship(b, a.id, strength);

  const importance = Math.round(strength * 5);
  remember(
    a,
    {
      type: "trade",
      importance,
      relatedAgentId: b.id,
      description: `Traded ${Math.round(gotA)} ${want} for ${Math.round(gotB)} ${give} with ${b.describe()}`,
    },
    sim.day,
    sim.config,
  );
  remember(
    b,
    {
      type: "trade",
      importance,
      relatedAgentId: a.id,
      description: `Traded ${Math.round(gotB)} ${give} for ${Math.round(gotA)} ${want} with ${a.describe()}`,
    },
    sim.day,
    sim.config,
  );

  // Trading is a craft: repeated exchange grows the traders' skill, and
  // trust — the slow-moving currency of cooperation — grows on both sides.
  a.dailyPractice.trading = (a.dailyPractice.trading ?? 0) + 1;
  b.dailyPractice.trading = (b.dailyPractice.trading ?? 0) + 1;
  adjustTrust(a, b.id, 3);
  adjustTrust(b, a.id, 3);

  sim.logEvent(
    "trade_completed",
    `${a.describe()} traded ${Math.round(gotB)} ${give} for ${Math.round(gotA)} ${want} with ${b.describe()}`,
    a.id,
    b.id,
  );
}

/**
 * Spatial index: buckets agents by cell so "who is within range" is looked
 * up from a few buckets instead of scanning every agent. The cell size
 * defaults to the interaction range (as before); trade uses its own range.
 */
export function buildIndex(sim: Simulation, cellSize?: number): Map<string, Agent[]> {
  const cell = Math.max(1, cellSize ?? sim.config.relationshipInteractionRange);
  const index = new Map<string, Agent[]>();
  for (const agent of sim.agents) {
    if (!agent.alive) continue;
    const key = `${Math.floor(agent.x / cell)},${Math.floor(agent.y / cell)}`;
    let list = index.get(key);
    if (!list) {
      list = [];
      index.set(key, list);
    }
    list.push(agent);
  }
  return index;
}

/** All alive agents within interaction range of the given agent. */
export function findNearby(
  sim: Simulation,
  agent: Agent,
  index: Map<string, Agent[]>,
): Agent[] {
  const range = sim.config.relationshipInteractionRange;
  return findNearbyWithin(sim, agent, index, range);
}

/** All alive agents within an arbitrary Manhattan range (used by trade). */
export function findNearbyWithin(
  sim: Simulation,
  agent: Agent,
  index: Map<string, Agent[]>,
  range: number,
): Agent[] {
  const cell = Math.max(1, range);
  const cx = Math.floor(agent.x / cell);
  const cy = Math.floor(agent.y / cell);
  const out: Agent[] = [];
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const list = index.get(`${cx + i},${cy + j}`);
      if (!list) continue;
      for (const other of list) {
        if (other === agent || !other.alive) continue;
        if (Math.abs(other.x - agent.x) + Math.abs(other.y - agent.y) <= range) out.push(other);
      }
    }
  }
  return out;
}

/** Step 1: each alive agent may initiate one interaction with a random nearby agent. */
export function interactions(sim: Simulation, index: Map<string, Agent[]>): void {
  const { config, rng } = sim;
  const population = sim.agents.filter((a) => a.alive);
  for (const agent of population) {
    if (!chance(rng, config.interactionProbabilityPerDay)) continue;
    const nearby = findNearby(sim, agent, index);
    if (nearby.length === 0) continue;
    interact(sim, agent, choice(rng, nearby));
  }
}

/** One interaction: strength grows on both sides and both people remember it. */
export function interact(sim: Simulation, a: Agent, b: Agent): void {
  const { config, rng } = sim;
  const type = pickInteraction(rng);
  const growth = config.interactionGrowth[type];
  const firstMeeting = !getRelationship(a, b.id) && !getRelationship(b, a.id);

  if (!getRelationship(a, b.id)) setRelationship(a, b.id, "friend", 10);
  if (!getRelationship(b, a.id)) setRelationship(b, a.id, "friend", 10);
  adjustRelationship(a, b.id, growth);
  adjustRelationship(b, a.id, growth);

  const importance = Math.round(growth * 5);
  remember(
    a,
    { type: "interaction", importance, relatedAgentId: b.id, description: describeAction(type, b) },
    sim.day,
    config,
  );
  remember(
    b,
    { type: "interaction", importance, relatedAgentId: a.id, description: describeAction(type, a) },
    sim.day,
    config,
  );

  // Observers see a meeting when two people first make contact. Routine
  // daily chatter stays between them (it would flood the event feed).
  if (firstMeeting) {
    sim.logEvent("interaction", `${a.describe()} met ${b.describe()}`, a.id, b.id);
  }

  // Every interaction is also a little exchange of language and symbols
  // (Phase 5): communication conventions emerge from contact.
  languageExchange(sim, a, b);
  languageSpread(sim, a, b);
  languageSpread(sim, b, a);
}

function pickInteraction(rng: () => number): InteractionType {
  const total = INTERACTION_WEIGHTS.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng() * total;
  for (const [type, weight] of INTERACTION_WEIGHTS) {
    roll -= weight;
    if (roll < 0) return type;
  }
  return "greet";
}

function describeAction(type: InteractionType, other: Agent): string {
  const verb =
    type === "help"
      ? "helped"
      : type === "spend_time"
        ? "spent time with"
        : type === "talk"
          ? "talked with"
          : "greeted";
  return `${verb} ${other.describe()}`;
}

/**
 * Step 2: a single adult with no partner may form a partnership with the
 * nearby compatible adult (opposite sex, not family) whose relationship
 * strength with them is highest and at least partnerThreshold.
 */
export function partnerships(sim: Simulation, index: Map<string, Agent[]>): void {
  const { config } = sim;
  const population = sim.agents.filter((a) => a.alive);
  for (const agent of population) {
    if (!agent.isAdult(config) || agent.partner) continue;
    const candidates = findNearby(sim, agent, index).filter(
      (other) =>
        other.isAdult(config) &&
        !other.partner &&
        other.sex !== agent.sex &&
        !isFamily(agent, other) &&
        relationshipStrength(agent, other.id) >= config.partnerThreshold,
    );
    if (candidates.length === 0) continue;

    candidates.sort(
      (p, q) => relationshipStrength(q, agent.id) - relationshipStrength(p, agent.id) || p.id - q.id,
    );
    const partner = candidates[0];
    agent.partner = partner;
    partner.partner = agent;
    const strength = Math.max(config.partnerThreshold, relationshipStrength(agent, partner.id));
    setRelationship(agent, partner.id, "partner", strength);
    setRelationship(partner, agent.id, "partner", strength);

    remember(
      agent,
      { type: "partnership", importance: 70, relatedAgentId: partner.id, description: `Met ${partner.describe()}` },
      sim.day,
      config,
    );
    remember(
      partner,
      { type: "partnership", importance: 70, relatedAgentId: agent.id, description: `Met ${agent.describe()}` },
      sim.day,
      config,
    );
    sim.logEvent("partnership", `${agent.describe()} and ${partner.describe()} became partners`, agent.id, partner.id);
  }
}

/** True if the two agents are close blood family (parent/child/sibling). */
export function isFamily(a: Agent, b: Agent): boolean {
  if (a.parents.includes(b) || b.parents.includes(a)) return true;
  if (a.children.includes(b) || b.children.includes(a)) return true;
  return a.parents.some((p) => p.children.includes(b));
}

/**
 * Step 3: each partner pair that is adult, old enough, healthy enough and
 * unrelated may have a child, with probability scaled by the couple's
 * fertility trait.
 */
export function reproduction(sim: Simulation): void {
  const { config, rng } = sim;
  const population = sim.agents.filter((a) => a.alive);
  for (const agent of population) {
    const partner = agent.partner;
    if (!agent.alive || !partner || !partner.alive) continue;
    if (agent.id >= partner.id) continue; // process each pair only once
    if (!agent.isAdult(config) || !partner.isAdult(config)) continue;
    if (agent.age < config.reproductionAge || partner.age < config.reproductionAge) continue;
    if (agent.health < config.reproductionMinHealth || partner.health < config.reproductionMinHealth)
      continue;
    if (isFamily(agent, partner)) continue;

    const fertility = (agent.traits.fertility + partner.traits.fertility) / 2;
    const probability = Math.max(0, config.reproductionProbabilityPerDay * (1 + fertility));
    if (!chance(rng, probability)) continue;

    sim.createChild(agent, partner);
  }
}
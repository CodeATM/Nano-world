/**
 * migration.ts — Why and where people move (Phase 3).
 *
 * Migration is a *decision*, made once per day in the daily phase, never a
 * teleport. A person looks at how good life is where they are, compares it
 * against a grid of candidate locations, and if a clearly better spot
 * exists they set a migration target and then simply walk toward it (the
 * normal per-tick movement carries them there over several days).
 *
 * A location is scored by a weighted utility:
 *
 *   food + resources - distance - crowding + family pull
 *
 * Every component is configurable. There is no sophisticated AI — this is
 * deliberately crude utility, and it is fully deterministic (no randomness
 * is consumed, so migration never disturbs reproducibility).
 *
 * Family-aware: people with partners, young children or living parents
 * weigh being near that family heavily. This is influence, not control —
 * they CAN leave, they just rarely do while the family is happy where it is.
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import {
  regionKeyOf,
  regionCenter,
  populationByRegion,
  foodByRegion,
  resourceByRegion,
  maxOf,
} from "./regions.ts";
import { remember } from "./memory.ts";

/** Manhattan distance used as the plain "how far" cost. */
function manhattan(ax: number, ay: number, bx: number, by: number): number {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/**
 * The daily migration step. For every living adult that is not already
 * travelling, decide whether their current location is good enough; if not,
 * choose the best candidate destination and set a migration target.
 */
export function considerMigrations(sim: Simulation): void {
  const { config } = sim;
  if (config.migrationEnabled !== 1) return;

  const pop = populationByRegion(sim.agents, config.migrationRegionSize);
  const food = foodByRegion(sim.world, config.migrationRegionSize);
  const resource = resourceByRegion(sim.world, config.migrationRegionSize);
  const maxFood = maxOf(food);
  const maxResource = maxOf(resource);
  const maxCrowd = maxOf(pop);

  for (const agent of sim.agents) {
    if (!agent.alive || agent.isChild(config) || agent.migrationTarget) continue;
    migrateIfBetter(sim, agent, { pop, food, resource, maxFood, maxResource, maxCrowd });
  }
}

interface DensityContext {
  pop: Map<string, number>;
  food: Map<string, number>;
  resource: Map<string, number>;
  maxFood: number;
  maxResource: number;
  maxCrowd: number;
}

/** Decides whether the agent should move, and where, this day. */
function migrateIfBetter(sim: Simulation, agent: Agent, ctx: DensityContext): void {
  const { config, world } = sim;
  const current = locationUtility(sim, agent, agent.x, agent.y, ctx);
  if (current >= config.migrationThreshold) return; // happy enough where we are

  const step = Math.max(2, config.migrationSampleStep);
  let best: { x: number; y: number; score: number } | null = null;
  for (let y = 0; y < world.height; y += step) {
    for (let x = 0; x < world.width; x += step) {
      if (!world.walkable(x, y)) continue;
      const score = locationUtility(sim, agent, x, y, ctx);
      if (!best || score > best.score) {
        best = { x, y, score };
      }
    }
  }

  if (!best || best.score <= current) return; // nowhere is clearly better
  agent.migrationTarget = { x: best.x, y: best.y };
  sim.migrationsTotal++;
  sim.migrationsToday++;
  agent.dailyPractice.navigation = (agent.dailyPractice.navigation ?? 0) + 1;
  remember(
    agent,
    {
      type: "migration",
      importance: Math.round(40 + 10 * (best.score - current)),
      relatedAgentId: null,
      description: `Moved toward (${best.x},${best.y}) looking for a better life`,
    },
    sim.day,
    config,
  );
  sim.logEvent(
    "agent_migrated",
    `${agent.describe()} left for (${best.x},${best.y})`,
    agent.id,
  );
}

/**
 * Scores how good a location is for this agent, all components normalised
 * to roughly 0..1 so the configured weights stay meaningful.
 */
export function locationUtility(
  sim: Simulation,
  agent: Agent,
  x: number,
  y: number,
  ctx: DensityContext,
): number {
  const { config } = sim;
  const size = config.migrationRegionSize;
  const key = regionKeyOf(x, y, size);

  const foodScore = (ctx.food.get(key) ?? 0) / ctx.maxFood;
  const resourceScore = (ctx.resource.get(key) ?? 0) / ctx.maxResource;
  const crowdScore = (ctx.pop.get(key) ?? 0) / ctx.maxCrowd;

  // Distance cost: how far the candidate is from where the agent is now.
  const maxDist = Math.max(1, sim.world.width + sim.world.height);
  const distanceCost = manhattan(agent.x, agent.y, x, y) / maxDist;

  // Family pull: nearness to the family's centre of mass (0 when alone).
  const family = agent.familyCenter();
  let familyScore = 0;
  if (family.count > 0) {
    familyScore = 1 - manhattan(x, y, family.x, family.y) / maxDist;
    // Young children weigh far more than an aged parent's memory of home.
    const youngChildren = agent.children.filter((c) => c.alive && c.age < config.adultAge).length;
    const influence = Math.min(1, family.count * 0.5 + youngChildren * 0.5);
    familyScore *= influence;
  }

  // Climate (Phase 6): people drift toward hospitable, resource-rich land
  // and away from the frozen or parched places. A pure read, no randomness.
  const climateScore =
    config.climateEnabled === 1
      ? sim.world.climateDesirabilityAt(x, y, config.weatherRegionSize)
      : 0.5;

  return (
    config.migrationFoodWeight * foodScore +
    config.migrationResourceWeight * resourceScore +
    config.migrationFamilyWeight * familyScore +
    config.migrationClimateWeight * climateScore -
    config.migrationDistanceWeight * distanceCost -
    config.migrationCrowdingWeight * crowdScore
  );
}

export function regionLabel(sim: Simulation, x: number, y: number): string {
  const size = sim.config.migrationRegionSize;
  return `r${regionKeyOf(x, y, size)}`;
}

export function regionCenterOf(sim: Simulation, x: number, y: number): { x: number; y: number } {
  return regionCenter(regionKeyOf(x, y, sim.config.migrationRegionSize), sim.config.migrationRegionSize);
}

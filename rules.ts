/**
 * rules.ts — The rules of the body.
 *
 * Everything here runs once per agent per tick and is independent of the
 * agent's decisions (decisions live in agent.ts, consequences live here).
 * Every per-day rate is divided by ticksPerDay so the numbers in config.ts
 * stay human-readable ("12 hunger per day", not "0.5 per hour").
 *
 * Death causes are returned so the simulation can log *why* someone died.
 */

import type { Config } from "./config.ts";
import { chance } from "./rng.ts";
import type { RNG } from "./rng.ts";
import type { Agent } from "./agent.ts";
import { medicineEffects, travelCostMultiplier } from "./knowledge.ts";

export type DeathCause =
  | "health reached zero"
  | "starvation"
  | "old age"
  | "disease"
  | null;

/**
 * Applies one tick of body rules to an agent. Returns a death cause if the
 * agent died this tick, otherwise null. `weatherEnergyMultiplier` (1 by
 * default) is how the day's weather makes travel more tiring.
 */
export function tick(
  agent: Agent,
  config: Config,
  rng: RNG,
  weatherEnergyMultiplier = 1,
): DeathCause {
  // Traits modify how the body works. Values are clamped to [-0.5, 0.5],
  // so multipliers stay within [0.5, 1.5]. This is where traits become
  // real: a person with hunger resistance simply needs less food, etc.
  const t = agent.traits;
  const hungerRate = config.hungerRatePerDay * (1 - t.hungerResistance);
  const moveCost =
    config.energyMoveCostPerDay * (1 - t.movement) * weatherEnergyMultiplier * travelCostMultiplier(agent) *
    (agent.science.has("cartography") ? 0.9 : 1);
  const restGain = config.energyRestGainPerDay * (1 + t.energy);
  const sickLoss = config.sicknessHealthLossPerDay * (1 - t.health);
  const severeHungerLoss = config.healthSevereHungerLossPerDay * (1 - t.health);
  const exhaustionLoss = config.healthExhaustionLossPerDay * (1 - t.health);
  const regen = config.healthRegenerationPerDay * (1 + t.health);
  // Phase 6: disease drains health faster than a cold, and medicine helps.
  const med = medicineEffects(agent);
  const diseaseLoss =
    agent.disease != null
      ? (agent.disease.def.severity * config.diseaseSeverityScale * med.healthLossScale) /
        config.ticksPerDay
      : 0;

  // Time passes: age in years advances by one hour.
  agent.age += 1 / (config.ticksPerDay * config.daysPerYear);

  // Hunger always grows; eating is the only way to bring it down.
  agent.hunger = Math.min(config.hungerMax, agent.hunger + hungerRate / config.ticksPerDay);

  // Energy: moving burns it, resting rebuilds it. Disease makes moving
  // harder (a sick traveller tires faster).
  if (agent.resting) {
    agent.energy = Math.min(config.energyMax, agent.energy + restGain / config.ticksPerDay);
  } else {
    const cost = moveCost * (agent.disease ? 1.25 : 1);
    agent.energy = Math.max(0, agent.energy - cost / config.ticksPerDay);
  }

  // Sickness: healthy people can catch it, sick people bleed health and
  // might recover on their own.
  if (agent.sick) {
    agent.health -= sickLoss / config.ticksPerDay;
    if (chance(rng, config.sicknessRecoveryProbabilityPerDay / config.ticksPerDay)) {
      agent.sick = false;
    }
  } else if (chance(rng, config.sicknessProbabilityPerDay / config.ticksPerDay)) {
    agent.sick = true;
  }

  // Phase 6 disease: persistent health drain and a real risk of death.
  if (agent.disease) {
    agent.health -= diseaseLoss;
    const mortalityRisk =
      (agent.disease.def.mortality * config.diseaseSeverityScale) /
      Math.max(1, agent.disease.def.duration) /
      config.ticksPerDay;
    if (chance(rng, mortalityRisk)) {
      agent.alive = false;
      return "disease";
    }
  }

  // Health damage from neglect: sustained hunger and exhaustion.
  if (agent.hunger >= config.hungerSevere) {
    agent.health -= severeHungerLoss / config.ticksPerDay;
  }
  if (agent.energy <= 0) {
    agent.health -= exhaustionLoss / config.ticksPerDay;
  }

  // Health recovery: when the body is coping (not hungry, not exhausted,
  // not sick, not diseased) it slowly heals. This is what makes survival
  // possible — without it, health only ever goes down.
  const coping =
    agent.hunger < config.hungerSevere &&
    agent.energy > 0 &&
    !agent.sick &&
    !agent.disease;
  if (coping) {
    agent.health = Math.min(100, agent.health + (regen * med.recoveryScale) / config.ticksPerDay);
  }

  // Death checks, in a fixed order so the outcome is deterministic.
  if (agent.health <= 0) {
    agent.alive = false;
    return "health reached zero";
  }
  if (agent.hunger >= config.hungerMax) {
    agent.alive = false;
    return "starvation";
  }
  if (agent.age > config.oldAgeStart) {
    const riskPerTick =
      ((agent.age - config.oldAgeStart) * config.oldAgeRiskPerYear) /
      config.daysPerYear /
      config.ticksPerDay;
    if (chance(rng, riskPerTick)) {
      agent.alive = false;
      return "old age";
    }
  }
  return null;
}

/**
 * disease.ts — Diseases and their spread (Phase 6).
 *
 * Diseases are world entities with real properties (infectivity, severity,
 * incubation, duration, mortality, immunity). They spread through contact:
 * family, groups, settlements, trade routes and migration all put people in
 * contact, so a dense settlement spreads disease far faster than an isolated
 * family. Diseases are not all deadly, they can be survived, and surviving
 * can grant immunity. Diseases also drift over time — a mild cough can
 * slowly become something worse.
 */

import type { Simulation } from "./simulation.ts";
import { chance, choice, uniform } from "./rng.ts";
import type { RNG } from "./rng.ts";
import { buildIndex, findNearbyWithin } from "./society.ts";
import { remember } from "./memory.ts";
import { regionKeyOf } from "./regions.ts";
import { populationByRegion } from "./regions.ts";

export interface DiseaseDef {
  id: string;
  name: string;
  /** Base chance (0..1) to transmit on a day of close contact. */
  infectivity: number;
  /** Health lost per day while ill. */
  severity: number;
  /** Days before symptoms begin (unused beyond flavour for now). */
  incubation: number;
  /** Typical days of illness before recovery. */
  duration: number;
  /** Chance of dying over the whole illness. */
  mortality: number;
  /** Chance of lasting immunity after surviving. */
  immunityChance: number;
}

export interface DiseaseState {
  def: DiseaseDef;
  infectedDay: number;
}

const DISEASE_NAMES = [
  "Marsh Fever",
  "Red Cough",
  "Bone Rot",
  "River Sickness",
  "Night Shivers",
  "Yellow Plague",
  "Grey Wasting",
  "Summer Sore",
];

/** Creates `count` seeded diseases with varied properties. */
export function createDiseases(count: number, rng: RNG): DiseaseDef[] {
  const diseases: DiseaseDef[] = [];
  const used = new Set<string>();
  for (let i = 0; i < Math.max(1, count); i++) {
    let name = choice(rng, DISEASE_NAMES);
    while (used.has(name)) name = choice(rng, DISEASE_NAMES);
    used.add(name);
    diseases.push({
      id: `disease-${i}`,
      name,
      infectivity: uniform(rng, 0.1, 0.6),
      severity: uniform(rng, 3, 14),
      incubation: Math.round(uniform(rng, 1, 5)),
      duration: Math.round(uniform(rng, 4, 14)),
      mortality: uniform(rng, 0.02, 0.3),
      immunityChance: uniform(rng, 0.3, 0.9),
    });
  }
  return diseases;
}

/** The daily disease phase: advance, transmit, introduce, recover, mutate. */
export function updateDiseases(sim: Simulation): void {
  const { config } = sim;
  if (config.diseaseEnabled !== 1) return;

  advanceInfections(sim);
  introduceDiseases(sim);
  transmitDiseases(sim);
  detectOutbreaks(sim);
}

/** A disease with no living carrier can enter the population naturally: a
 *  visitor carries it into a settlement, and dense regions are more likely
 *  to be the entry point. This is the seed that lets an outbreak emerge. */
function introduceDiseases(sim: Simulation): void {
  const { config } = sim;
  const regions = populationByRegion(sim.agents, config.weatherRegionSize);
  if (regions.size === 0) return;
  const total = [...regions.values()].reduce((s, n) => s + n, 0);

  for (const def of sim.diseases) {
    if (sim.agents.some((a) => a.alive && (a.disease?.def.id === def.id || a.immunities.has(def.id)))) continue;
    // Weighted pick: a region's chance scales with how packed it is.
    let roll = sim.rng() * total;
    let key = "";
    let density = 0;
    for (const [regionKey, count] of regions) {
      roll -= count;
      if (roll <= 0) {
        key = regionKey;
        density = count;
        break;
      }
    }
    const probability = config.diseaseIntroductionChancePerDay * (1 + config.diseaseDensityFactor * density);
    if (!chance(sim.rng, Math.min(0.9, probability))) continue;
    const targets = sim.agents.filter((a) => a.alive && regionKeyOf(a.x, a.y, config.weatherRegionSize) === key);
    if (targets.length === 0) continue;
    const carrier = choice(sim.rng, targets);
    carrier.disease = { def, infectedDay: sim.day };
    sim.logEvent("disease_started", `${def.name} appeared in ${key}`, carrier.id);
  }
}

/** Recoveries and the passage of time for the already infected. */
function advanceInfections(sim: Simulation): void {
  const { config } = sim;
  for (const agent of sim.agents) {
    if (!agent.alive || !agent.disease) continue;
    const def = agent.disease.def;
    const sickDays = sim.day - agent.disease.infectedDay;
    if (sickDays >= def.duration) {
      agent.disease = null;
      if (chance(sim.rng, def.immunityChance)) agent.immunities.add(def.id);
      remember(
        agent,
        { type: "disease", importance: 60, relatedAgentId: null, description: `Survived ${def.name}` },
        sim.day,
        config,
      );
      sim.logEvent("disease_recovered", `${agent.describe()} recovered from ${def.name}`, agent.id);
    }
  }
}

/** Infected people spread the disease to nearby susceptible people. */
function transmitDiseases(sim: Simulation): void {
  const { config } = sim;
  const index = buildIndex(sim);
  const range = Math.max(2, config.relationshipInteractionRange);

  for (const infected of sim.agents) {
    if (!infected.alive || !infected.disease) continue;
    const def = infected.disease.def;
    const nearby = findNearbyWithin(sim, infected, index, range);
    // Density: a crowd multiplies the chance. Compute once per infected.
    const density = 1 + config.diseaseDensityFactor * nearby.length;
    for (const other of nearby) {
      if (!other.alive || other.disease || other.immunities.has(def.id)) continue;
      let chanceMult = density;
      // Close family catches it more easily.
      const closeFamily =
        other.parents.includes(infected) ||
        infected.parents.includes(other) ||
        other.children.includes(infected) ||
        infected.children.includes(other) ||
        other.partner === infected;
      if (closeFamily) chanceMult *= 1.6;
      const probability = Math.min(0.9, config.diseaseTransmissionChancePerDay * def.infectivity * chanceMult);
      if (!chance(sim.rng, probability)) continue;

      other.disease = { def, infectedDay: sim.day };
      maybeMutate(sim, def);
      if (firstCarrierOf(sim, def.id, other.id)) {
        sim.logEvent("disease_started", `${def.name} appeared in ${regionKeyOf(other.x, other.y, config.weatherRegionSize)}`, other.id);
      } else {
        sim.logEvent("disease_spread", `${other.describe()} caught ${def.name}`, other.id);
      }
    }
  }
}

/** Before the outbreak event is about the first-ever case. */
function firstCarrierOf(sim: Simulation, diseaseId: string, exceptAgentId: number): boolean {
  for (const a of sim.agents) {
    if (!a.alive || a.id === exceptAgentId) continue;
    if (a.disease && a.disease.def.id === diseaseId) return false;
    if (a.immunities.has(diseaseId)) return false;
  }
  return true;
}

/** Diseases drift: transmission occasionally tweaks their properties. */
function maybeMutate(sim: Simulation, def: DiseaseDef): void {
  if (!chance(sim.rng, 0.01)) return;
  def.severity = Math.max(1, Math.min(20, def.severity + uniform(sim.rng, -2, 2)));
  def.infectivity = Math.max(0.05, Math.min(0.9, def.infectivity + uniform(sim.rng, -0.1, 0.1)));
  def.mortality = Math.max(0.01, Math.min(0.5, def.mortality + uniform(sim.rng, -0.03, 0.03)));
  sim.logEvent("disease_spread", `${def.name} mutated`, undefined);
}

/** A region with a sudden cluster of sick people is an outbreak.
 *  Tracking is per-simulation so restarts stay reproducible. */
function detectOutbreaks(sim: Simulation): void {
  const { config } = sim;
  const size = config.weatherRegionSize;
  const byRegion = new Map<string, { count: number; disease: string }>();
  for (const agent of sim.agents) {
    if (!agent.alive || !agent.disease) continue;
    const key = regionKeyOf(agent.x, agent.y, size);
    const existing = byRegion.get(key) ?? { count: 0, disease: agent.disease.def.name };
    existing.count++;
    byRegion.set(key, existing);
  }
  for (const [key, info] of byRegion) {
    const flag = `${key}|${info.disease}`;
    if (info.count >= 5 && !sim.flaggedOutbreaks.has(flag)) {
      sim.flaggedOutbreaks.add(flag);
      sim.diseaseOutbreaks++;
      sim.logEvent(
        "disease_outbreak",
        `An outbreak of ${info.disease} struck region ${key} (${info.count} ill)`,
        undefined,
        undefined,
        sim.causeOfShortage(),
      );
    }
  }
}

/** How many people are currently ill (for stats/observer). */
export function infectedCount(sim: Simulation): number {
  let count = 0;
  for (const a of sim.agents) if (a.alive && a.disease) count++;
  return count;
}
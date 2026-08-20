/**
 * settlements.ts — Settlement detection (Phase 3).
 *
 * Settlements are NEVER created by a scripted rule ("if 20 people, make a
 * village"). The engine only watches the world and *recognises* that a
 * persistent cluster of people has formed: a region with enough people,
 * living close together, for long enough, with access to resources.
 *
 * A settlement is a pure observation of population behaviour:
 *   { id, x, y, population, foundingDay, resourceAccess, populationHistory }
 *
 * It forms when a region stays above `settlementMinPopulation` for
 * `settlementPersistenceDays` days, and dissolves when the population
 * drifts away (again observed, never forced). Nothing about the simulation
 * changes when a settlement is detected — the people keep doing whatever
 * they were doing, which is the point.
 */

import type { Simulation } from "./simulation.ts";
import { regionKeyOf, regionCenter, populationByRegion, foodByRegion, resourceByRegion } from "./regions.ts";

export interface Settlement {
  id: number;
  /** The region key this settlement was detected in ("rx,ry"). */
  regionKey: string;
  /** Centre of the detected region. */
  x: number;
  y: number;
  population: number;
  foundingDay: number;
  /** Food/material availability in the region at the time of detection. */
  resourceAccess: { food: number; wood: number; stone: number };
  populationHistory: { day: number; population: number }[];
  /** Consecutive days the region has been below the minimum population. */
  lowDays: number;
  /** Day the settlement was observed to have dissolved, or null if active. */
  dissolvedDay: number | null;
  /** Derived classification (hamlet/village/town/city/major city), from real scale. */
  classification: "hamlet" | "village" | "town" | "city" | "major city";
  /** Id of the polity that holds this settlement, if any. */
  polityId: number | null;
  /** Id of the civilization this settlement belongs to, if any. */
  civilizationId: number | null;
}

/** The daily settlement-detection step. */
export function updateSettlements(sim: Simulation): void {
  const { config } = sim;
  const size = config.settlementRegionSize;
  const pop = populationByRegion(sim.agents, size);
  const food = foodByRegion(sim.world, size);
  const resource = resourceByRegion(sim.world, size);

  const active = new Map<string, Settlement>();
  for (const s of sim.settlements) if (s.dissolvedDay === null) active.set(s.regionKey, s);

  for (const [key, count] of pop) {
    const qualifies = count >= config.settlementMinPopulation;
    const track = sim.settlementTrack.get(key) ?? { days: 0, population: 0 };
    track.days = qualifies ? track.days + 1 : 0;
    track.population = count;
    sim.settlementTrack.set(key, track);

    const existing = active.get(key);
    if (existing) {
      existing.population = count;
      existing.lowDays = qualifies ? 0 : existing.lowDays;
      if (existing.populationHistory.length > 2000) existing.populationHistory.shift();
      existing.populationHistory.push({ day: sim.day, population: count });
      continue;
    }

    if (qualifies && track.days >= config.settlementPersistenceDays) {
      const center = regionCenter(key, size);
      const settlement: Settlement = {
        id: ++sim.settlementSeq,
        regionKey: key,
        x: center.x,
        y: center.y,
        population: count,
        foundingDay: sim.day,
        resourceAccess: {
          food: food.get(key) ?? 0,
          wood: resource.get(key) ?? 0,
          stone: 0,
        },
        populationHistory: [{ day: sim.day, population: count }],
        lowDays: 0,
        dissolvedDay: null,
        classification: "hamlet",
        polityId: null,
        civilizationId: null,
      };
      sim.settlements.push(settlement);
      sim.settlementFormations++;
      sim.logEvent("settlement_detected", `A settlement formed in region ${key} (${count} people)`, undefined, settlement.id);
    }
  }

  // Dissolution: an existing settlement whose region no longer qualifies.
  for (const settlement of active.values()) {
    const count = pop.get(settlement.regionKey) ?? 0;
    if (count >= config.settlementMinPopulation) {
      settlement.lowDays = 0;
      continue;
    }
    settlement.lowDays++;
    settlement.population = count;
    settlement.populationHistory.push({ day: sim.day, population: count });
    if (settlement.lowDays >= config.settlementDissolutionDays) {
      settlement.dissolvedDay = sim.day;
      settlement.population = 0;
      sim.settlementDissolutions++;
      sim.logEvent(
        "settlement_dissolved",
        `The settlement in ${settlement.regionKey} dispersed`,
        undefined,
        settlement.id,
      );
    }
  }
}

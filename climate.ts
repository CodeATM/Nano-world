/**
 * climate.ts — Slow-moving regional climate (Phase 6).
 *
 * Climate is WEATHER'S parent: weather changes every day, climate changes
 * over years. Each region carries a temperature and rainfall tendency, a
 * humidity, and frequencies of drought and storms. The climate drifts very
 * slowly (a seeded random walk once a year) and everything downstream —
 * weather, regrowth, disease, disasters, migration — reads these values.
 */

import type { Simulation } from "./simulation.ts";
import { uniform } from "./rng.ts";
import { regionKeyOf } from "./regions.ts";
import type { ClimateState } from "./climate-types.ts";
import { neutralClimate } from "./climate-types.ts";

/** Initialises climate for every region of the world (once, at construction). */
export function initClimate(sim: Simulation): void {
  const { config, world } = sim;
  const size = config.weatherRegionSize;
  const cols = Math.ceil(config.width / size);
  const rows = Math.ceil(config.height / size);
  for (let ry = 0; ry < rows; ry++) {
    for (let rx = 0; rx < cols; rx++) {
      const key = `${rx},${ry}`;
      const temperature = uniform(sim.rng, -0.5, 0.5);
      const rainfall = uniform(sim.rng, 0.2, 0.8);
      world.climate.set(key, {
        temperature,
        rainfall,
        humidity: uniform(sim.rng, 0.2, 0.8),
        variability: Math.max(0.05, config.climateVariability + uniform(sim.rng, -0.1, 0.1)),
        droughtFrequency: clamp01(0.1 + (0.5 - rainfall) * 0.3),
        stormFrequency: clamp01(0.1 + rainfall * 0.3),
      });
    }
  }
}

/** The yearly climate drift: every region wanders a little. */
export function updateClimate(sim: Simulation): void {
  const { config, world } = sim;
  if (config.climateEnabled !== 1) return;
  let changed = 0;
  for (const [, climate] of world.climate) {
    const drift = config.climateChangePerYear;
    climate.temperature = clamp(climate.temperature + uniform(sim.rng, -drift, drift), -1, 1);
    climate.rainfall = clamp01(climate.rainfall + uniform(sim.rng, -drift, drift));
    climate.humidity = clamp01(climate.humidity + uniform(sim.rng, -drift, drift) * 0.5);
    climate.variability = clamp01(climate.variability + uniform(sim.rng, -drift, drift) * 0.5);
    climate.droughtFrequency = clamp01(0.1 + (0.5 - climate.rainfall) * 0.3);
    climate.stormFrequency = clamp01(0.1 + climate.rainfall * 0.3);
    if (Math.abs(climate.temperature) > 0.7 || Math.abs(climate.rainfall - 0.5) > 0.4) changed++;
  }
  if (changed > 0) {
    sim.logEvent(
      "climate_changed",
      changed === 1 ? "The climate shifted in one region" : `The climate shifted in ${changed} regions`,
      undefined,
    );
  }
}

/** How pleasant a region's climate is (0..1) — used by migration. */
export function climateDesirability(climate: ClimateState): number {
  const tempScore = 1 - Math.abs(climate.temperature);
  const rainScore = 1 - Math.abs(climate.rainfall - 0.5) * 2;
  return clamp01((tempScore * 0.6 + rainScore * 0.4));
}

/** Long-term rainfall effect on food regrowth (0.6 .. 1.2). */
export function climateRegrowMultiplier(climate: ClimateState): number {
  return clamp01(0.6 + climate.rainfall * 0.6);
}

/** How much a humid climate raises disease transmission (1 + humidity). */
export function climateDiseaseMultiplier(climate: ClimateState): number {
  return 1 + climate.humidity * 0.6;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

export function climateAt(sim: Simulation, x: number, y: number): ClimateState {
  const key = regionKeyOf(x, y, sim.config.weatherRegionSize);
  return sim.world.climate.get(key) ?? neutralClimate();
}

export { neutralClimate };
/**
 * weather.ts — Daily regional weather and the seasonal cycle (Phase 6).
 *
 * Weather is local (one state per weather region), changes day by day, and
 * is driven by the region's slow climate plus the season. It has real
 * consequences: rain grows more food, cold and heat cost more energy,
 * storms make travel punishing. Nothing here is scripted — each day's
 * weather is drawn from climate + season + seeded randomness.
 */

import type { Simulation } from "./simulation.ts";
import { chance, uniform } from "./rng.ts";
import { regionKeyOf } from "./regions.ts";
import type { WeatherState, WeatherType } from "./weather-types.ts";
import { neutralWeather } from "./weather-types.ts";
import type { ClimateState } from "./climate-types.ts";
import { neutralClimate } from "./climate-types.ts";

export type Season = "spring" | "summer" | "autumn" | "winter";

/** The season at a given day, from the day-of-year cycle. */
export function seasonOf(day: number, daysPerYear: number): Season {
  const phase = (day % daysPerYear) / daysPerYear;
  if (phase < 0.25) return "spring";
  if (phase < 0.5) return "summer";
  if (phase < 0.75) return "autumn";
  return "winter";
}

/** Normalised seasonal temperature offset in [-1, 1] (summer warm, winter cold). */
export function seasonalTemperature(day: number, daysPerYear: number): number {
  const phase = (day % daysPerYear) / daysPerYear;
  return Math.sin(2 * Math.PI * (phase - 0.25));
}

/** Normalised seasonal rainfall offset in [-1, 1] (a wet spring/autumn). */
export function seasonalRainfall(day: number, daysPerYear: number): number {
  const phase = (day % daysPerYear) / daysPerYear;
  return Math.sin(2 * Math.PI * (phase - 0.5));
}

/** Builds the per-region weather for today, driven by climate + season. */
export function updateWeather(sim: Simulation): void {
  const { config, world } = sim;
  const previousSeason = seasonOf(sim.day - 1, config.daysPerYear);
  const currentSeason = seasonOf(sim.day, config.daysPerYear);
  if (config.seasonsEnabled === 1 && previousSeason !== currentSeason) {
    sim.logEvent("season_changed", `The season changed to ${currentSeason}`, undefined);
  }

  if (config.weatherEnabled !== 1) return;
  const size = config.weatherRegionSize;
  const tempSeason = config.seasonsEnabled === 1 ? seasonalTemperature(sim.day, config.daysPerYear) : 0;
  const rainSeason = config.seasonsEnabled === 1 ? seasonalRainfall(sim.day, config.daysPerYear) : 0;

  const keys = new Set<string>();
  for (const agent of sim.agents) if (agent.alive) keys.add(regionKeyOf(agent.x, agent.y, size));

  for (const key of keys) {
    const climate = world.climate.get(key) ?? neutralClimate();
    const variability = climate.variability;
    const temp =
      climate.temperature +
      tempSeason * 0.45 +
      uniform(sim.rng, -variability, variability) * 0.3;
    const wet =
      climate.rainfall +
      rainSeason * 0.25 +
      uniform(sim.rng, -variability, variability) * 0.3;
    const stormChance = climate.stormFrequency;

    let type: WeatherType = "clear";
    if (temp >= 0.55) type = "heat";
    else if (temp <= -0.5) type = "cold";
    else if (wet >= 0.5) type = chance(sim.rng, stormChance) ? "storm" : "rain";
    else if (wet >= 0.2) type = "cloudy";

    const state = weatherFor(type);
    world.weather.set(key, state);
  }
}

/** The multipliers that follow from a weather type. */
export function weatherFor(type: WeatherType): WeatherState {
  switch (type) {
    case "clear":
      return { type, temperature: 0, regrowMultiplier: 1, energyMultiplier: 1 };
    case "cloudy":
      return { type, temperature: 0, regrowMultiplier: 1, energyMultiplier: 1 };
    case "rain":
      return { type, temperature: 0.1, regrowMultiplier: 1.4, energyMultiplier: 1.1 };
    case "storm":
      return { type, temperature: 0, regrowMultiplier: 1.1, energyMultiplier: 1.55 };
    case "heat":
      return { type, temperature: 0.8, regrowMultiplier: 0.85, energyMultiplier: 1.25 };
    case "cold":
      return { type, temperature: -0.8, regrowMultiplier: 0.8, energyMultiplier: 1.3 };
  }
}

/** Neutral fallback climate for regions never initialised. */
export function neutralClimateFallback(): ClimateState {
  return neutralClimate();
}

export { neutralWeather };
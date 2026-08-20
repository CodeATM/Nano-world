/**
 * weather-types.ts — Shared weather types (Phase 6).
 *
 * Weather types live here (not in weather.ts) so the world, observers and
 * weather engine can all reference them without circular imports.
 */

export type WeatherType = "clear" | "cloudy" | "rain" | "storm" | "heat" | "cold";

/** One weather region's state for a day, with its real effects. */
export interface WeatherState {
  type: WeatherType;
  /** Normalised temperature (-1 cold .. 1 hot). */
  temperature: number;
  /** Multiplier on food regrowth in this region today. */
  regrowMultiplier: number;
  /** Multiplier on movement energy cost (weather that tires you). */
  energyMultiplier: number;
}

/** Neutral weather: no effect at all. */
export function neutralWeather(): WeatherState {
  return { type: "clear", temperature: 0, regrowMultiplier: 1, energyMultiplier: 1 };
}

/** Human label for a weather type (used by the observer UI). */
export const WEATHER_LABELS: Record<WeatherType, string> = {
  clear: "Clear",
  cloudy: "Cloudy",
  rain: "Rain",
  storm: "Storm",
  heat: "Heat",
  cold: "Cold",
};
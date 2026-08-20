/**
 * climate-types.ts — Shared climate types (Phase 6).
 */

export interface ClimateState {
  /** -1 (cold) .. 1 (hot). */
  temperature: number;
  /** 0 (dry) .. 1 (wet). */
  rainfall: number;
  /** 0 (dry air) .. 1 (humid). */
  humidity: number;
  /** How much daily weather noise this region has. */
  variability: number;
  /** 0..1 chance weighting of drought disasters. */
  droughtFrequency: number;
  /** 0..1 chance weighting of storm disasters. */
  stormFrequency: number;
}

export function neutralClimate(): ClimateState {
  return { temperature: 0, rainfall: 0.5, humidity: 0.5, variability: 0.2, droughtFrequency: 0.1, stormFrequency: 0.1 };
}
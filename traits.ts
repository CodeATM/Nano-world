/**
 * traits.ts — Inheritable traits.
 *
 * A trait is a small additive modifier that changes how a person's body
 * works. Five traits, all clamped to [traitMin, traitMax]:
 *
 *   health            reduces all health damage and boosts healing
 *   hungerResistance  hunger rises more slowly
 *   movement          moving costs less energy
 *   energy            resting restores more energy
 *   fertility         increases the chance of having children
 *
 * Children inherit the average of their parents' traits plus a small,
 * seeded mutation. Over generations this is what lets traits drift and
 * evolve — nothing here is scripted.
 */

import type { Config } from "./config.ts";
import { chance, uniform } from "./rng.ts";
import type { RNG } from "./rng.ts";

export const TRAIT_KEYS = ["health", "hungerResistance", "movement", "energy", "fertility"] as const;
export type TraitKey = (typeof TRAIT_KEYS)[number];

export interface Traits {
  health: number;
  hungerResistance: number;
  movement: number;
  energy: number;
  fertility: number;
}

/** The neutral baseline: every trait at 0 (no effect). */
export function zeroTraits(): Traits {
  return { health: 0, hungerResistance: 0, movement: 0, energy: 0, fertility: 0 };
}

/** Random starting traits for the initial population, within ±traitStartSpread. */
export function randomTraits(config: Config, rng: RNG): Traits {
  const traits = zeroTraits();
  for (const key of TRAIT_KEYS) {
    traits[key] = clamp(uniform(rng, -config.traitStartSpread, config.traitStartSpread), config);
  }
  return traits;
}

/**
 * A child's traits = average of both parents + a small mutation.
 * Each trait mutates independently with `traitMutationChance`, by up to
 * `traitMutationStrength`, then is clamped. Seeded, so inheritance is
 * fully reproducible.
 */
export function inheritTraits(a: Traits, b: Traits, config: Config, rng: RNG): Traits {
  const traits = zeroTraits();
  for (const key of TRAIT_KEYS) {
    let value = (a[key] + b[key]) / 2;
    if (chance(rng, config.traitMutationChance)) {
      value += uniform(rng, -config.traitMutationStrength, config.traitMutationStrength);
    }
    traits[key] = clamp(value, config);
  }
  return traits;
}

/** Keeps trait values inside the configured limits, always. */
export function clamp(value: number, config: Config): number {
  return Math.max(config.traitMin, Math.min(config.traitMax, value));
}

/** Human-readable lines for inspection, e.g. "  Health        +8%". */
export function formatTraits(traits: Traits): string[] {
  const labels: [TraitKey, string][] = [
    ["health", "Health"],
    ["hungerResistance", "Hunger resist"],
    ["movement", "Movement"],
    ["energy", "Energy"],
    ["fertility", "Fertility"],
  ];
  return labels.map(([key, label]) => `  ${label.padEnd(14)} ${formatPercent(traits[key])}`);
}

function formatPercent(value: number): string {
  return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(0)}%`;
}
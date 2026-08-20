/**
 * rng.ts — Deterministic randomness.
 *
 * Every random decision in the whole simulation flows through ONE seeded
 * PRNG instance. Because the generator is pure arithmetic (mulberry32),
 * the exact same seed always produces the exact same sequence of numbers,
 * on any machine, in any Node version.
 *
 * This is what makes the simulation reproducible: run the same seed and
 * config twice and you get byte-for-byte the same world.
 *
 * RNG is an opaque type: `() => number` returning a value in [0, 1).
 */

/** A random number generator: each call returns a value in [0, 1). */
export type RNG = () => number;

/**
 * Creates a seeded PRNG (mulberry32).
 *
 * Why mulberry32 and not Math.random()?
 *   - Math.random() cannot be seeded, so two runs would differ.
 *   - mulberry32 is ~10 lines, deterministic, and perfectly fine for a
 *     simulation with only ~100 agents. No need for a heavy library.
 */
export function seededRng(seed: number): RNG {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Random integer in [min, max] inclusive. Used for world size, ages, etc. */
export function randomInt(rng: RNG, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/** Random float in [min, max). Used for starting stats like hunger/health. */
export function uniform(rng: RNG, min: number, max: number): number {
  return rng() * (max - min) + min;
}

/** Returns true with probability `p`. Used for sickness, regrowth, death rolls. */
export function chance(rng: RNG, p: number): boolean {
  return rng() < p;
}

/** Picks one random element from a non-empty array. Used for wandering direction. */
export function choice<T>(rng: RNG, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)] as T;
}

/**
 * Returns a NEW array with the elements in random order.
 * Used to make movement direction unbiased (agents do not always prefer
 * one direction when several are equally valid).
 */
export function shuffled<T>(rng: RNG, arr: readonly T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j] as T;
    copy[j] = tmp as T;
  }
  return copy;
}

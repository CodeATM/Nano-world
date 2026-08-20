/**
 * regions.ts — Coarse spatial summaries of the world.
 *
 * Used by migration (to score candidate destinations cheaply) and by
 * settlement detection (to find persistent clusters). Everything here is a
 * pure read recomputed once per day — no state, no randomness.
 */

import type { Agent } from "./agent.ts";
import type { World } from "./world.ts";

export function regionKeyOf(x: number, y: number, size: number): string {
  return `${Math.floor(x / size)},${Math.floor(y / size)}`;
}

export function regionCenter(key: string, size: number): { x: number; y: number } {
  const [rx, ry] = key.split(",").map(Number);
  return { x: (rx! + 0.5) * size, y: (ry! + 0.5) * size };
}

/** Living population per region: Map<regionKey, count>. */
export function populationByRegion(agents: Agent[], size: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const agent of agents) {
    if (!agent.alive) continue;
    const key = regionKeyOf(agent.x, agent.y, size);
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/** Total food per region: Map<regionKey, foodUnits>. */
export function foodByRegion(world: World, size: number): Map<string, number> {
  const out = new Map<string, number>();
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      const food = world.food[y]![x]!;
      if (food <= 0) continue;
      const key = regionKeyOf(x, y, size);
      out.set(key, (out.get(key) ?? 0) + food);
    }
  }
  return out;
}

/** Total material resource quantity per region: Map<regionKey, units>. */
export function resourceByRegion(world: World, size: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const node of world.resources) {
    if (node.quantity <= 0) continue;
    const key = regionKeyOf(node.x, node.y, size);
    out.set(key, (out.get(key) ?? 0) + node.quantity);
  }
  return out;
}

/** The maximum value in a count map, or 1 so divisions never explode. */
export function maxOf(map: Map<string, number>): number {
  let max = 1;
  for (const value of map.values()) if (value > max) max = value;
  return max;
}

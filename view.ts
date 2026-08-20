/**
 * view.ts — ASCII visualization of the world.
 *
 * Deliberately ugly. The point of the visualizer is to help us UNDERSTAND
 * the simulation at a glance, not to be a product. Rendering is pure:
 * it never mutates the world, so it is safe to call at any time.
 *
 * Symbols:
 *   ~   water
 *   .   land
 *   f   food (at least 1 unit)
 *   o   living person
 *   x   dead person
 *
 * A person overlays food and water on its cell, so you can see where people
 * gather (and where the dead lie).
 */

import type { Agent } from "./agent.ts";
import type { World } from "./world.ts";

export function render(world: World, agents: Agent[]): string {
  const grid: string[][] = [];
  for (let y = 0; y < world.height; y++) {
    grid.push([]);
    for (let x = 0; x < world.width; x++) {
      grid[y].push(world.water[y][x] ? "~" : ".");
    }
  }

  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      if (world.food[y][x] > 0) grid[y][x] = "f";
    }
  }

  for (const agent of agents) {
    grid[agent.y][agent.x] = agent.alive ? "o" : "x";
  }

  return grid.map((row) => row.join("")).join("\n");
}

export function legend(): string {
  return "Legend: ~ water | . land | f food | o person | x dead";
}

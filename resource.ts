/**
 * resource.ts — The generic resource model (Phase 3).
 *
 * A resource is anything a person can gather, carry, store and exchange.
 * The system is deliberately generic so later phases (water, metal, ore,
 * fuel, ...) only have to add a type and a spawn rule.
 *
 *   ResourceType   food | wood | stone   (extensible)
 *   ResourceNode   a patch of one resource at a fixed position with a
 *                  finite quantity that regenerates over time
 *
 * Food is special: it stays in the grid (Phase 1 system) and is eaten on
 * the spot or harvested into inventories. Wood and stone live as nodes in
 * the world and must be gathered by walking to them.
 *
 * Nodes are spawned in clusters ("resource areas"), not scattered evenly,
 * so different parts of the map genuinely have different resources. This
 * uneven geography is what creates the pressure to move and to trade.
 */

import type { Config } from "./config.ts";
import type { RNG } from "./rng.ts";
import { randomInt } from "./rng.ts";
import type { World } from "./world.ts";

/** The resource kinds the world knows about. Food is the survival resource. */
export type ResourceType = "food" | "wood" | "stone";

/** All known resource types, in a stable order (used for iteration). */
export const RESOURCE_TYPES: ResourceType[] = ["food", "wood", "stone"];

/** Human labels used in events and stats. */
export const RESOURCE_LABELS: Record<ResourceType, string> = {
  food: "food",
  wood: "wood",
  stone: "stone",
};

/** Material resources are gathered from nodes; food comes from the grid. */
export const MATERIAL_RESOURCE_TYPES: ResourceType[] = ["wood", "stone"];

/**
 * A single resource node: one patch of a material resource at a fixed
 * position. Quantity is fractional so per-tick gathering can be smooth.
 */
export interface ResourceNode {
  id: number;
  type: ResourceType;
  x: number;
  y: number;
  /** Current amount (grows back toward `maximumQuantity`). */
  quantity: number;
  /** The most this node can ever hold. */
  maximumQuantity: number;
  /** Amount regenerated per day (whole number + fractional chance). */
  regenPerDay: number;
}

/** Number of nodes placed per spawned cluster. */
const NODES_PER_CLUSTER: Record<ResourceType, number> = { food: 0, wood: 4, stone: 3 };
/** Rough maximum quantity of a single cluster (used to size cluster count). */
const CLUSTER_STRENGTH: Record<ResourceType, number> = { food: 0, wood: 120, stone: 80 };

/**
 * Creates the material resource nodes for a fresh world.
 * Strategy: `amount` total quantity is split into a few clusters; each
 * cluster scatters a handful of nodes around a random land cell. All rng
 * consumption is seeded, so the exact layout is reproducible.
 */
export function spawnResourceNodes(
  config: Config,
  world: World,
  rng: RNG,
): ResourceNode[] {
  const nodes: ResourceNode[] = [];
  let id = 1;

  for (const type of MATERIAL_RESOURCE_TYPES) {
    const amount = type === "wood" ? config.woodAmount : config.stoneAmount;
    if (amount <= 0) continue;
    const regen = type === "wood" ? config.woodRegenPerDay : config.stoneRegenPerDay;
    const clusterCount = Math.max(1, Math.round(amount / CLUSTER_STRENGTH[type]));
    const nodesPerCluster = NODES_PER_CLUSTER[type];
    const perNode = amount / (clusterCount * nodesPerCluster);

    for (let c = 0; c < clusterCount; c++) {
      const center = world.randomLandCell(rng);
      for (let n = 0; n < nodesPerCluster; n++) {
        const pos = scatterNear(world, center.x, center.y, 4, rng);
        nodes.push({
          id: id++,
          type,
          x: pos.x,
          y: pos.y,
          quantity: perNode,
          maximumQuantity: perNode,
          regenPerDay: regen,
        });
      }
    }
  }
  return nodes;
}

/** A random land cell within `radius` (Manhattan) of (cx, cy), falling back to the center. */
function scatterNear(
  world: World,
  cx: number,
  cy: number,
  radius: number,
  rng: RNG,
): { x: number; y: number } {
  for (let attempt = 0; attempt < 8; attempt++) {
    const x = Math.max(0, Math.min(world.width - 1, cx + randomInt(rng, -radius, radius)));
    const y = Math.max(0, Math.min(world.height - 1, cy + randomInt(rng, -radius, radius)));
    if (world.walkable(x, y)) return { x, y };
  }
  return { x: cx, y: cy };
}

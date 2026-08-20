/**
 * territory.ts — Group territory (Phase 4).
 *
 * Territory is never assigned. It emerges from where a group actually is:
 * a group claims the land around its centre that it uses — where its
 * members live, where food and materials are, where water provides a
 * strategic advantage. Claims grow when the group is strong and shrink when
 * it weakens; when two groups want the same land, territory.ts hands the
 * overlap to conflict.ts.
 */

import type { Simulation } from "./simulation.ts";
import type { Group } from "./groups.ts";

/** The value of one cell as territory: food, nearby materials, water access. */
export function cellValue(sim: Simulation, x: number, y: number): number {
  const { world } = sim;
  let value = world.foodAt(x, y);
  for (const node of world.resources) {
    if (node.quantity <= 0) continue;
    const d = Math.abs(node.x - x) + Math.abs(node.y - y);
    if (d <= 2) value += node.type === "wood" ? 2 : 1.5;
  }
  // Water is a strategic resource: rivers/lakes are worth defending.
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (world.inBounds(nx, ny) && world.isWater(nx, ny)) {
        value += 1;
        break;
      }
    }
  }
  return value;
}

/** Daily territory update: expand, shrink, and drop cells the group left. */
export function updateTerritory(sim: Simulation): void {
  const { config } = sim;
  if (config.territoryEnabled !== 1) return;

  for (const group of sim.groups) {
    if (group.dissolvedDay !== null) continue;
    const center = { x: Math.round(group.x), y: Math.round(group.y) };
    const radius = group.territoryRadius;

    // Strong groups expand; weak groups lose ground.
    const strength = group.cohesion * 0.5 + group.influence * 0.5;
    if (strength >= 60 && radius < config.territoryClaimRadius && sim.rng() < config.territoryExpandChancePerDay) {
      group.territoryRadius++;
      sim.logEvent(
        "territory_expanded",
        `${group.name} expanded its territory (radius ${group.territoryRadius})`,
        group.leaderId ?? undefined,
        group.id,
      );
    } else if (strength < 30 && radius > 1) {
      group.territoryRadius--;
      sim.logEvent(
        "territory_lost",
        `${group.name} lost part of its territory (radius ${group.territoryRadius})`,
        group.leaderId ?? undefined,
        group.id,
      );
    }

    // Rebuild the claim around the current centre, keeping only valuable cells.
    const next = new Set<string>();
    for (let y = center.y - radius; y <= center.y + radius; y++) {
      for (let x = center.x - radius; x <= center.x + radius; x++) {
        if (!sim.world.walkable(x, y)) continue;
        const dx = x - center.x;
        const dy = y - center.y;
        if (dx * dx + dy * dy > radius * radius) continue;
        const nearMember = memberNear(sim, group, x, y);
        const valuable = cellValue(sim, x, y) >= 2;
        if (nearMember || (valuable && group.memberIds.size >= sim.config.groupMinSize)) {
          next.add(`${x},${y}`);
        }
      }
    }
    group.territoryCells = next;
  }
}

function memberNear(sim: Simulation, group: Group, x: number, y: number): boolean {
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    if (Math.abs(member.x - x) + Math.abs(member.y - y) <= 3) return true;
  }
  return false;
}

/** Cells claimed by both groups — the seed of every territorial dispute. */
export function overlappingCells(a: Group, b: Group): Set<string> {
  const out = new Set<string>();
  if (a.territoryCells.size <= b.territoryCells.size) {
    for (const cell of a.territoryCells) if (b.territoryCells.has(cell)) out.add(cell);
  } else {
    for (const cell of b.territoryCells) if (a.territoryCells.has(cell)) out.add(cell);
  }
  return out;
}

/** Total claimed territory value for a group (its "land worth"). */
export function territoryValue(sim: Simulation, group: Group): number {
  let total = 0;
  for (const cell of group.territoryCells) {
    const [x, y] = cell.split(",").map(Number);
    total += cellValue(sim, x!, y!);
  }
  return total;
}

/** Whether a group has any living members inside a given region key. */
export function hasPresenceIn(sim: Simulation, group: Group, regionKey: string): boolean {
  const size = sim.config.groupRegionSize;
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    const key = `${Math.floor(member.x / size)},${Math.floor(member.y / size)}`;
    if (key === regionKey) return true;
  }
  return false;
}
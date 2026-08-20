/**
 * conflict.ts — Group conflict and its consequences (Phase 4).
 *
 * Conflict is a progression, never a sudden "war": tension grows into a
 * dispute, then a threat, then repeated confrontation. It emerges from real
 * pressures — overlapping territory, resource scarcity, hostile relations —
 * and it has real costs: injuries, deaths, lost resources, broken trust,
 * weakened groups and lost territory. Conflict resolution is not guaranteed;
 * a conflict can also simply end when one side collapses.
 */

import type { Simulation } from "./simulation.ts";
import type { Group } from "./groups.ts";
import type { Agent } from "./agent.ts";
import { chance } from "./rng.ts";
import { overlappingCells } from "./territory.ts";
import { relationshipStrength } from "./relationships.ts";
import { adjustTrust } from "./trust.ts";
import { remember } from "./memory.ts";
import { regionKeyOf } from "./regions.ts";

export type ConflictStage = "tension" | "dispute" | "threat" | "confrontation" | "resolved";

export interface Conflict {
  id: number;
  groupA: number;
  groupB: number;
  cause: "territory" | "resource" | "hostility";
  startDay: number;
  stage: ConflictStage;
  /** 0..100 — how much violence has actually happened. */
  intensity: number;
  location: { x: number; y: number };
  casualties: { deaths: number; injuries: number };
  /** The day the stage last advanced (escalation timer). */
  lastStageDay: number;
  resolvedDay: number | null;
  resolution: string | null;
}

/** Number of overlapping cells before two groups treat it as a dispute. */
const OVERLAP_THRESHOLD = 3;
/** Max active conflicts, to keep a crowded world from flooding with them. */
const MAX_CONFLICTS = 40;

/** Finds the active conflict between two groups, if any. */
export function conflictBetween(sim: Simulation, a: number, b: number): Conflict | undefined {
  return sim.conflicts.find(
    (c) =>
      c.stage !== "resolved" &&
      ((c.groupA === a && c.groupB === b) || (c.groupA === b && c.groupB === a)),
  );
}

/** The daily conflict phase: detect, escalate, fight, and resolve. */
export function updateConflicts(sim: Simulation): void {
  const { config } = sim;
  if (config.conflictEnabled !== 1) {
    for (const c of sim.conflicts) if (c.stage !== "resolved") c.stage = "resolved";
    return;
  }

  detectNewConflicts(sim);
  for (const conflict of sim.conflicts) {
    if (conflict.stage === "resolved") continue;
    advanceStage(sim, conflict);
    if (conflict.stage === "confrontation") fightDay(sim, conflict);
    maybeResolve(sim, conflict);
    damageRelationships(sim, conflict);
  }

  // A conflict between groups that have since dissolved is moot.
  for (const conflict of sim.conflicts) {
    if (conflict.stage === "resolved") continue;
    const a = sim.groups.find((g) => g.id === conflict.groupA);
    const b = sim.groups.find((g) => g.id === conflict.groupB);
    if ((a && a.dissolvedDay !== null) || (b && b.dissolvedDay !== null)) {
      conflict.stage = "resolved";
      conflict.resolvedDay = sim.day;
      conflict.resolution = "one side dissolved";
    }
  }
}

/** Finds pairs of groups with a reason to fight. */
function detectNewConflicts(sim: Simulation): void {
  const active = sim.groups.filter((g) => g.dissolvedDay === null && g.memberIds.size >= sim.config.groupMinSize);
  if (active.length < 2) return;
  let activeCount = sim.conflicts.filter((c) => c.stage !== "resolved").length;

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      if (activeCount >= MAX_CONFLICTS) return;
      const a = active[i]!;
      const b = active[j]!;
      if (conflictBetween(sim, a.id, b.id)) continue;
      const overlap = overlappingCells(a, b);
      const relation = a.diplomacy.get(b.id) ?? 0;
      const sameRegion = Math.abs(a.x - b.x) + Math.abs(a.y - b.y) <= sim.config.territoryClaimRadius;

      // Allies do not fight each other.
      if (relation > 60) continue;

      let cause: Conflict["cause"] | null = null;
      if (overlap.size >= OVERLAP_THRESHOLD && sim.config.territoryEnabled === 1) {
        cause = "territory";
      } else if (relation <= -40 && sameRegion) {
        cause = "hostility";
      } else if (sameRegion && regionIsScarce(sim, a, b)) {
        cause = "resource";
      }
      if (!cause) continue;

      const location = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const conflict: Conflict = {
        id: ++sim.conflictSeq,
        groupA: a.id,
        groupB: b.id,
        cause,
        startDay: sim.day,
        stage: "tension",
        intensity: 5,
        location,
        casualties: { deaths: 0, injuries: 0 },
        lastStageDay: sim.day,
        resolvedDay: null,
        resolution: null,
      };
      sim.conflicts.push(conflict);
      activeCount++;
      a.conflictIds.push(conflict.id);
      b.conflictIds.push(conflict.id);
      a.diplomacy.set(b.id, -30);
      b.diplomacy.set(a.id, -30);
      sim.logEvent(
        "conflict_started",
        `${a.name} and ${b.name} are in tension over ${cause}`,
        undefined,
        conflict.id,
      );
    }
  }
}

/** Tension grows into disputes, threats, and finally confrontation. */
function advanceStage(sim: Simulation, conflict: Conflict): void {
  if (conflict.stage === "confrontation") return;
  if (sim.day - conflict.lastStageDay < sim.config.conflictEscalationDays) return;
  const order: ConflictStage[] = ["tension", "dispute", "threat", "confrontation"];
  const idx = order.indexOf(conflict.stage);
  const next = order[idx + 1];
  if (!next) return;
  conflict.stage = next;
  conflict.lastStageDay = sim.day;
  conflict.intensity = Math.min(100, conflict.intensity + 25);
  const a = sim.groups.find((g) => g.id === conflict.groupA);
  const b = sim.groups.find((g) => g.id === conflict.groupB);
  sim.logEvent(
    "conflict_escalated",
    `The dispute between ${a?.name ?? conflict.groupA} and ${b?.name ?? conflict.groupB} escalated to ${next}`,
    undefined,
    conflict.id,
  );
}

/** A day of actual fighting: injuries, deaths, lost resources, fleeing. */
function fightDay(sim: Simulation, conflict: Conflict): void {
  const { config } = sim;
  const a = sim.groups.find((g) => g.id === conflict.groupA);
  const b = sim.groups.find((g) => g.id === conflict.groupB);
  if (!a || !b) return;

  const fighters = groupFighters(sim, a).concat(groupFighters(sim, b));
  if (fighters.length === 0) return;

  // Deaths and injuries among the fighters.
  for (const fighter of fighters) {
    if (!fighter.alive) continue;
    if (chance(sim.rng, config.conflictDeathChancePerDay)) {
      sim.killAgent(fighter, "conflict");
      conflict.casualties.deaths++;
      conflict.intensity = Math.min(100, conflict.intensity + 5);
      sim.logEvent("conflict_casualty", `${fighter.describe()} died in the conflict`, fighter.id, conflict.id);
    } else if (chance(sim.rng, config.conflictInjuryChancePerDay)) {
      fighter.health = Math.max(0, fighter.health - 25);
      conflict.casualties.injuries++;
      remember(fighter, { type: "conflict", importance: 70, relatedAgentId: null, description: "Injured in the conflict" }, sim.day, config);
    }
  }

  // Resources are destroyed: conflict is expensive.
  for (const group of [a, b]) {
    for (const type of Object.keys(group.resources) as (keyof typeof group.resources)[]) {
      const qty = group.resources[type] ?? 0;
      if (qty > 0) group.resources[type] = Math.max(0, qty - qty * 0.05);
    }
    group.cohesion = Math.max(0, group.cohesion - 2);
  }

  // Some members flee the violence and leave the group.
  for (const group of [a, b]) {
    for (const memberId of [...group.memberIds]) {
      const member = sim.agents[memberId];
      if (!member || !member.alive) continue;
      if (member.health < 30 && chance(sim.rng, 0.1)) {
        group.memberIds.delete(memberId);
        member.groupId = null;
        member.migrationTarget = {
          x: member.x + (sim.rng() - 0.5) * 12,
          y: member.y + (sim.rng() - 0.5) * 12,
        };
        remember(member, { type: "conflict", importance: 70, relatedAgentId: null, description: "Fled the conflict" }, sim.day, config);
      }
    }
  }
}

/** Living adult members of a group, close enough to the fight to fight. */
function groupFighters(sim: Simulation, group: Group): Agent[] {
  const out: Agent[] = [];
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (member && member.alive && !member.isChild(sim.config) && member.energy > 20) out.push(member);
  }
  return out;
}

/** A conflict can end peacefully, or just stop when someone collapses. */
function maybeResolve(sim: Simulation, conflict: Conflict): void {
  if (conflict.stage !== "confrontation") return;
  const a = sim.groups.find((g) => g.id === conflict.groupA);
  const b = sim.groups.find((g) => g.id === conflict.groupB);
  if (!a || !b) return;
  if (chance(sim.rng, sim.config.conflictResolutionChancePerDay)) {
    resolveConflict(sim, conflict, a, b, "they settled");
    return;
  }
  // Attrition: a group that has lost too much simply cannot fight on.
  const strengthA = a.memberIds.size * (a.cohesion / 100) * (1 + a.influence / 100);
  const strengthB = b.memberIds.size * (b.cohesion / 100) * (1 + b.influence / 100);
  if (Math.min(strengthA, strengthB) <= 0.8 && strengthA !== strengthB) {
    const winner = strengthA > strengthB ? a : b;
    const loser = winner === a ? b : a;
    resolveConflict(sim, conflict, winner, loser, `${loser.name} could not keep fighting`);
  }
}

/** Ends a conflict: territory is reallocated and relations turn hostile. */
function resolveConflict(
  sim: Simulation,
  conflict: Conflict,
  a: Group,
  b: Group,
  resolution: string,
): void {
  conflict.stage = "resolved";
  conflict.resolvedDay = sim.day;
  conflict.resolution = resolution;
  a.diplomacy.set(b.id, -50);
  b.diplomacy.set(a.id, -50);

  // The stronger side keeps the disputed land; a tie splits it.
  const strengthA = a.memberIds.size * (a.cohesion / 100) * (1 + a.influence / 100);
  const strengthB = b.memberIds.size * (b.cohesion / 100) * (1 + b.influence / 100);
  const overlap = overlappingCells(a, b);
  if (strengthA > strengthB * 1.1) {
    for (const cell of overlap) b.territoryCells.delete(cell);
    sim.logEvent("territory_lost", `${b.name} lost disputed territory to ${a.name}`, undefined, b.id);
  } else if (strengthB > strengthA * 1.1) {
    for (const cell of overlap) a.territoryCells.delete(cell);
    sim.logEvent("territory_lost", `${a.name} lost disputed territory to ${b.name}`, undefined, a.id);
  } else {
    let count = 0;
    for (const cell of overlap) {
      if (count % 2 === 0) a.territoryCells.delete(cell);
      else b.territoryCells.delete(cell);
      count++;
    }
  }

  sim.logEvent("conflict_resolved", `The conflict between ${a.name} and ${b.name} ended — ${resolution}`, undefined, conflict.id);
}

/** Fighting poisons relationships and trust between the two sides. */
function damageRelationships(sim: Simulation, conflict: Conflict): void {
  const a = sim.groups.find((g) => g.id === conflict.groupA);
  const b = sim.groups.find((g) => g.id === conflict.groupB);
  if (!a || !b) return;
  const damage = conflict.stage === "confrontation" ? 2 : 0.5;
  for (const memberA of a.memberIds) {
    for (const memberB of b.memberIds) {
      const x = sim.agents[memberA];
      const y = sim.agents[memberB];
      if (!x || !y || !x.alive || !y.alive) continue;
      const rel = relationshipStrength(x, memberB);
      if (rel > 0) {
        const existing = x.relationships.find((r) => r.agentId === memberB);
        if (existing) existing.strength = Math.max(0, existing.strength - damage);
        const existingB = y.relationships.find((r) => r.agentId === memberA);
        if (existingB) existingB.strength = Math.max(0, existingB.strength - damage);
      }
      adjustTrust(x, memberB, -damage);
      adjustTrust(y, memberA, -damage);
    }
  }
}

/** Whether the region both groups share is running low on food (competition). */
function regionIsScarce(sim: Simulation, a: Group, b: Group): boolean {
  const size = sim.config.groupRegionSize;
  const key = regionKeyOf(Math.round((a.x + b.x) / 2), Math.round((a.y + b.y) / 2), size);
  let food = 0;
  for (let y = 0; y < sim.world.height; y++) {
    for (let x = 0; x < sim.world.width; x++) {
      if (regionKeyOf(x, y, size) === key) food += sim.world.food[y][x] ?? 0;
    }
  }
  const population = [...a.memberIds, ...b.memberIds].length;
  return food < population * 2;
}
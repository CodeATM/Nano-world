/**
 * diplomacy.ts — Relations between groups (Phase 4).
 *
 * Groups do not get friendships by decree. Their relation (from -100
 * hostile to +100 allied) changes because of what actually happens between
 * them: shared threats draw rivals together, trade warms relations, and
 * fighting poisons them. Alliances form when a relation gets warm enough,
 * and an alliance changes behaviour — allies help each other through
 * shortages and do not fight each other.
 */

import type { Simulation } from "./simulation.ts";
import type { Group } from "./groups.ts";
import { conflictBetween } from "./conflict.ts";
import { adjustTrust } from "./trust.ts";
import { remember } from "./memory.ts";

const ALLIANCE_THRESHOLD = 60;
const HOSTILE_THRESHOLD = -50;

/** The daily diplomacy phase between all pairs of active groups. */
export function dailyDiplomacy(sim: Simulation): void {
  const { config } = sim;
  if (config.diplomacyEnabled !== 1) return;
  const active = sim.groups.filter((g) => g.dissolvedDay === null && g.memberIds.size > 0);
  if (active.length < 2) return;

  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i]!;
      const b = active[j]!;
      const relation = a.diplomacy.get(b.id) ?? 0;
      const delta = relationDelta(sim, a, b);
      const next = clampRelation(relation + delta);
      a.diplomacy.set(b.id, next);
      b.diplomacy.set(a.id, next);

      // Alliances form when a relation gets warm enough.
      if (next >= ALLIANCE_THRESHOLD && relation < ALLIANCE_THRESHOLD) {
        a.diplomacy.set(b.id, 80);
        b.diplomacy.set(a.id, 80);
        sim.logEvent("diplomacy_change", `${a.name} and ${b.name} formed an alliance`, undefined, a.id);
      } else if (next <= -HOSTILE_THRESHOLD && relation > -HOSTILE_THRESHOLD) {
        sim.logEvent("diplomacy_change", `${a.name} and ${b.name} became rivals`, undefined, a.id);
      }

      if (next >= ALLIANCE_THRESHOLD) allianceSupport(sim, a, b);
    }
  }
}

/** How relations drift this day between two groups. */
function relationDelta(sim: Simulation, a: Group, b: Group): number {
  // Shared threat: both fight the same enemy -> they cooperate.
  let delta = 0;
  const sharedEnemy = sim.conflicts.some(
    (c) =>
      c.stage !== "resolved" &&
      ((c.groupA === a.id && c.groupB !== b.id) || (c.groupA === b.id && c.groupB !== a.id)) &&
      (c.groupA === a.id || c.groupA === b.id) &&
      (c.groupB === a.id || c.groupB === b.id),
  );
  if (sharedEnemy) delta += 1;

  // Warm personal bonds across the groups.
  let cross = 0;
  let crossCount = 0;
  for (const memberA of a.memberIds) {
    for (const memberB of b.memberIds) {
      const x = sim.agents[memberA];
      const y = sim.agents[memberB];
      if (!x || !y) continue;
      const rel = x.relationships.find((r) => r.agentId === memberB);
      if (rel) {
        cross += rel.strength;
        crossCount++;
      }
    }
  }
  if (crossCount > 0) delta += (cross / crossCount / 100) * 0.5;

  // Distance cools relations toward neutral.
  const distance = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  if (distance > sim.config.territoryClaimRadius * 4) delta -= Math.sign(delta || 1) * 0.5;
  return delta;
}

/** Allies help each other through shortages — assistance has a real cost. */
function allianceSupport(sim: Simulation, a: Group, b: Group): void {
  const needy = a.resources.food ?? 0 < (a.memberIds.size * 2) ? a : b.resources.food ?? 0 < (b.memberIds.size * 2) ? b : null;
  if (!needy) return;
  const donor = needy === a ? b : a;
  const pool = donor.resources.food ?? 0;
  if (pool < 2) return;
  const amount = Math.min(1, pool / 4);
  donor.resources.food = (donor.resources.food ?? 0) - amount;
  needy.resources.food = (needy.resources.food ?? 0) + amount;
  for (const memberId of needy.memberIds) {
    const member = sim.agents[memberId];
    if (member && member.alive) {
      adjustTrust(member, donor.leaderId ?? -1, 2);
    }
  }
  const donorLeader = donor.leaderId != null ? sim.agents[donor.leaderId] : null;
  if (donorLeader && donorLeader.alive) {
    remember(
      donorLeader,
      { type: "diplomacy", importance: 40, relatedAgentId: null, description: `Helped ${needy.name} during a shortage` },
      sim.day,
      sim.config,
    );
  }
}

function clampRelation(value: number): number {
  return Math.max(-100, Math.min(100, value));
}

/** Human label for a relation value. */
export function relationLabel(relation: number): string {
  if (relation >= 80) return "allied";
  if (relation >= 40) return "friendly";
  if (relation > -40) return "neutral";
  if (relation > -80) return "rival";
  return "hostile";
}

/** Whether two groups are allied enough that they will not fight. */
export function isAllied(a: Group, b: Group): boolean {
  return (a.diplomacy.get(b.id) ?? 0) >= ALLIANCE_THRESHOLD;
}
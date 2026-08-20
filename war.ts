/**
 * war.ts — Phase 7: Organized war.
 *
 * War is NOT every conflict. War emerges only when a serious, persistent
 * conflict (already at confrontation, high intensity, long duration) is
 * fought between organised political entities. It has participants, a goal,
 * a location, casualties, resource consumption, territorial changes and an
 * outcome — and it ends. Most conflicts never become war.
 */

import type { Simulation } from "./simulation.ts";
import { recordHistory } from "./history.ts";

export interface War {
  id: number;
  name: string;
  /** Polity ids on each side (both always polities). */
  sideA: number;
  sideB: number;
  cause: "territory" | "resource" | "hostility";
  startDay: number;
  endDay: number | null;
  location: { x: number; y: number };
  casualties: number;
  resourcesConsumed: number;
  territorialChange: boolean;
  outcome: "victory" | "defeat" | "stalemate" | null;
  winner: number | null;
}

function warName(id: number): string {
  return `War #${id}`;
}

/** The daily Phase-7 war step. */
export function warDailyPhase(sim: Simulation): void {
  if (sim.config.warEnabled !== 1) return;
  detectWars(sim);
  for (const war of sim.wars) {
    if (war.endDay !== null) continue;
    advanceWar(sim, war);
  }
}

/** A confrontation conflict between two different polities can become war. */
function detectWars(sim: Simulation): void {
  const active = sim.conflicts.filter(
    (c) => c.stage === "confrontation" && c.intensity >= 50 && sim.day - c.startDay >= 30 && c.resolvedDay === null,
  );
  for (const conflict of active) {
    const groupA = sim.groups.find((g) => g.id === conflict.groupA);
    const groupB = sim.groups.find((g) => g.id === conflict.groupB);
    if (!groupA || !groupB) continue;
    if (groupA.polityId === null || groupB.polityId === null) continue;
    if (groupA.polityId === groupB.polityId) continue;
    const already = sim.wars.some(
      (w) => w.endDay === null && ((w.sideA === groupA.polityId && w.sideB === groupB.polityId) || (w.sideA === groupB.polityId && w.sideB === groupA.polityId)),
    );
    if (already) continue;
    const id = ++sim.warSeq;
    const war: War = {
      id,
      name: warName(id),
      sideA: groupA.polityId,
      sideB: groupB.polityId,
      cause: conflict.cause === "territory" ? "territory" : conflict.cause === "resource" ? "resource" : "hostility",
      startDay: sim.day,
      endDay: null,
      location: { x: conflict.location?.x ?? groupA.x, y: conflict.location?.y ?? groupA.y },
      casualties: 0,
      resourcesConsumed: 0,
      territorialChange: false,
      outcome: null,
      winner: null,
    };
    sim.wars.push(war);
    sim.logEvent("war_started", `${war.name} broke out over ${war.cause}`);
    recordHistory(sim, "war", id, `${war.name} began between polity #${war.sideA} and polity #${war.sideB} over ${war.cause}`);
  }
}

function polityPopulation(sim: Simulation, polityId: number): number {
  const p = sim.polities.find((x) => x.id === polityId);
  if (!p || p.collapseDay !== null) return 0;
  return p.population;
}

function advanceWar(sim: Simulation, war: War): void {
  const popA = polityPopulation(sim, war.sideA);
  const popB = polityPopulation(sim, war.sideB);

  // Casualties: the weaker side loses fighters more often.
  const total = popA + popB;
  const chance = Math.min(0.5, sim.config.warCasualtyRatePerDay * (total > 0 ? 1 : 0));
  if (sim.auxRng() < chance) {
    const side = popA <= popB ? war.sideA : war.sideB;
    const group = sim.groups.find(
      (g) => g.polityId === side && g.dissolvedDay === null && g.memberIds.size > 0,
    );
    if (group) {
      const victimId = [...group.memberIds][Math.floor(sim.auxRng() * group.memberIds.size)];
      const victim = sim.agentIndex.get(victimId);
      if (victim && victim.alive) {
        sim.killAgent(victim, `war (${war.name})`);
        war.casualties++;
        sim.logEvent("war_casualty", `${war.name}: a fighter died in battle`, victim.id, undefined);
      }
    }
  }

  // Both sides burn resources prosecuting the war.
  for (const side of [war.sideA, war.sideB]) {
    const p = sim.polities.find((x) => x.id === side);
    if (!p || p.collapseDay !== null) continue;
    for (const type of ["food", "wood", "stone"] as const) {
      const take = Math.min((p.treasury[type] ?? 0), 0.5);
      p.treasury[type] = (p.treasury[type] ?? 0) - take;
      war.resourcesConsumed += take;
    }
  }

  // Occasional battle event.
  if (sim.auxRng() < 0.01) {
    sim.logEvent("war_battle", `${war.name}: a battle raged near (${Math.round(war.location.x)},${Math.round(war.location.y)})`);
  }

  // Ending conditions.
  const polityACollapsed = sim.polities.find((x) => x.id === war.sideA)?.collapseDay !== null;
  const polityBCollapsed = sim.polities.find((x) => x.id === war.sideB)?.collapseDay !== null;
  if (polityACollapsed || polityBCollapsed) {
    const winner = polityACollapsed ? war.sideB : war.sideA;
    const loser = polityACollapsed ? war.sideA : war.sideB;
    war.winner = winner;
    war.outcome = war.sideA === winner ? "victory" : "defeat";
    transferTerritory(sim, war, winner, loser);
    endWar(sim, war, winner);
    return;
  }

  const conflict = sim.conflicts.find(
    (c) => c.resolvedDay !== null && c.resolvedDay >= war.startDay && (
      (c.groupA === firstGroupOfPolity(sim, war.sideA) && c.groupB === firstGroupOfPolity(sim, war.sideB)) ||
      (c.groupA === firstGroupOfPolity(sim, war.sideB) && c.groupB === firstGroupOfPolity(sim, war.sideA))
    ),
  );
  if (conflict || sim.day - war.startDay > 250) {
    if (sim.day - war.startDay > 250) {
      war.outcome = "stalemate";
      war.winner = null;
      endWar(sim, war, null);
      return;
    }
    const winner = war.casualties % 2 === 0 ? (popA >= popB ? war.sideA : war.sideB) : (popA > popB ? war.sideA : war.sideB);
    war.outcome = "victory";
    war.winner = winner;
    transferTerritory(sim, war, winner, winner === war.sideA ? war.sideB : war.sideA);
    endWar(sim, war, winner);
  }
}

function firstGroupOfPolity(sim: Simulation, polityId: number): number | null {
  const p = sim.polities.find((x) => x.id === polityId);
  if (!p) return null;
  return [...p.groupIds][0] ?? null;
}

/** The winner gains border cells around the war location; the loser loses them. */
function transferTerritory(sim: Simulation, war: War, winner: number, loser: number): void {
  const loserPolity = sim.polities.find((x) => x.id === loser);
  if (!loserPolity) return;
  const size = sim.config.groupRegionSize;
  const gained = new Set<string>();
  for (const cell of loserPolity.borders) {
    const [rx, ry] = cell.split(",").map(Number);
    if (rx === undefined || ry === undefined) continue;
    const x = (rx + 0.5) * size;
    const y = (ry + 0.5) * size;
    if (Math.hypot(x - war.location.x, y - war.location.y) <= size * 2) {
      gained.add(cell);
      loserPolity.borders.delete(cell);
      war.territorialChange = true;
    }
  }
  const winnerPolity = sim.polities.find((x) => x.id === winner);
  if (winnerPolity && gained.size > 0) {
    for (const cell of gained) winnerPolity.borders.add(cell);
  }
}

function endWar(sim: Simulation, war: War, winner: number | null): void {
  war.endDay = sim.day;
  const label = winner === null ? "ended in stalemate" : `won by polity #${winner}`;
  sim.logEvent("war_ended", `${war.name} ${label} (${war.casualties} casualties, ${Math.round(war.resourcesConsumed)} resources consumed)`);
  recordHistory(sim, "war", war.id, `${war.name} ended: ${label}, ${war.casualties} casualties`);
  // Defeated sides sour: diplomacy relations between the polities plunge.
  for (const g of sim.groups) {
    if (g.dissolvedDay !== null) continue;
    if (g.polityId === war.sideA || g.polityId === war.sideB) {
      for (const other of sim.groups) {
        if (other === g || other.dissolvedDay !== null) continue;
        if (other.polityId === (g.polityId === war.sideA ? war.sideB : war.sideA)) {
          g.diplomacy.set(other.id, Math.max(-100, (g.diplomacy.get(other.id) ?? 0) - 40));
        }
      }
    }
  }
}


/**
 * education.ts — Phase 8: Education, law and crime.
 *
 * Education happens through real channels: parents teaching children,
 * apprentices following a skilled master, and schools founded by settlements
 * and polities that can afford them. Law emerges in polities and has real
 * effects (sharing, conflict damping, crime enforcement). Crime is never
 * random — it requires real need (hunger or poverty) and opportunity
 * (a richer target nearby), and it can be detected and punished.
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import type { Law } from "./political.ts";
import { regionKeyOf } from "./regions.ts";
import { recordHistory } from "./history.ts";

export interface School {
  id: number;
  x: number;
  y: number;
  ownerType: "settlement" | "polity";
  ownerId: number;
  foundedDay: number;
  dissolvedDay: number | null;
}

const LAW_TEMPLATES: { name: string; domain: Law["domain"]; strictness: number }[] = [
  { name: "Protection of property", domain: "property", strictness: 50 },
  { name: "Shared food in hard times", domain: "sharing", strictness: 60 },
  { name: "Non-violence within the polity", domain: "conflict", strictness: 40 },
  { name: "Justice and punishment", domain: "crime", strictness: 50 },
];

export function educationDailyPhase(sim: Simulation): void {
  if (sim.config.educationEnabled !== 1) return;
  apprenticeship(sim);
  foundSchools(sim);
  schoolEffects(sim);
  pruneSchools(sim);
}

/** A child follows a skilled adult in its settlement and learns by doing. */
function apprenticeship(sim: Simulation): void {
  const size = sim.config.settlementRegionSize;
  // One pass: collect the most skilled adult per region.
  const bestAdult = new Map<string, Agent>();
  for (const other of sim.agents) {
    if (!other.alive || !other.isAdult(sim.config)) continue;
    const key = regionKeyOf(other.x, other.y, size);
    const current = bestAdult.get(key);
    const skill = Object.values(other.skills).reduce((acc, s) => acc + s, 0);
    if (!current || skill > Object.values(current.skills).reduce((acc, s) => acc + s, 0)) {
      bestAdult.set(key, other);
    }
  }
  for (const a of sim.agents) {
    if (!a.alive || !a.isChild(sim.config)) continue;
    if (sim.auxRng() >= 0.1) continue;
    const best = bestAdult.get(regionKeyOf(a.x, a.y, size));
    if (!best) continue;
    a.education = Math.min(100, a.education + 0.5);
    for (const [skillKey, level] of Object.entries(best.skills)) {
      if (level >= 3 && sim.auxRng() < 0.05) {
        const current = a.skills[skillKey as keyof typeof a.skills] ?? 0;
        (a.skills as Record<string, number>)[skillKey] = Math.max(1, current);
      }
    }
  }
}

/** Settlements/polities with means and teachers found schools. */
function foundSchools(sim: Simulation): void {
  const chance = sim.config.schoolBuildChancePerDay;
  const activeSchools = sim.schools.filter((s) => s.dissolvedDay === null).length;
  if (activeSchools >= 40) return;
  const owners: { type: "settlement" | "polity"; id: number; x: number; y: number }[] = [];
  for (const s of sim.settlements) {
    if (s.dissolvedDay !== null || s.population < 10) continue;
    owners.push({ type: "settlement", id: s.id, x: s.x, y: s.y });
  }
  for (const p of sim.polities) {
    if (p.collapseDay !== null || p.population < 20) continue;
    owners.push({ type: "polity", id: p.id, x: p.center.x, y: p.center.y });
  }
  for (const owner of owners) {
    if (sim.auxRng() >= chance) continue;
    const hasTeacher = sim.agents.some(
      (a) =>
        a.alive &&
        a.education > 40 &&
        Math.hypot(a.x - owner.x, a.y - owner.y) <= sim.config.groupRegionSize * 2,
    );
    if (!hasTeacher) continue;
    const id = ++sim.schoolSeq;
    sim.schools.push({
      id,
      x: owner.x,
      y: owner.y,
      ownerType: owner.type,
      ownerId: owner.id,
      foundedDay: sim.day,
      dissolvedDay: null,
    });
    sim.logEvent("school_founded", `A school was founded near (${Math.round(owner.x)},${Math.round(owner.y)})`);
    recordHistory(sim, "school", id, `A school was founded`);
  }
}

/** Children near a school gain education each day. */
function schoolEffects(sim: Simulation): void {
  for (const school of sim.schools) {
    if (school.dissolvedDay !== null) continue;
    for (const a of sim.agents) {
      if (!a.alive || !a.isChild(sim.config)) continue;
      if (Math.hypot(a.x - school.x, a.y - school.y) > sim.config.groupRegionSize) continue;
      a.education = Math.min(100, a.education + 0.3);
    }
  }
}

function pruneSchools(sim: Simulation): void {
  for (const school of sim.schools) {
    if (school.dissolvedDay !== null) continue;
    const ownerGone =
      school.ownerType === "settlement"
        ? !sim.settlements.some((s) => s.id === school.ownerId && s.dissolvedDay === null)
        : !sim.polities.some((p) => p.id === school.ownerId && p.collapseDay === null);
    if (ownerGone) school.dissolvedDay = sim.day;
  }
}

// ---- Law ----------------------------------------------------------------------

export function lawDailyPhase(sim: Simulation): void {
  if (sim.config.lawEnabled !== 1) return;
  enactLaws(sim);
  applyLaws(sim);
}

/** Polities develop law when they have the population, knowledge and stability. */
function enactLaws(sim: Simulation): void {
  for (const p of sim.polities) {
    if (p.collapseDay !== null || p.population < 10) continue;
    if (p.laws.length >= LAW_TEMPLATES.length) continue;
    if (sim.auxRng() >= sim.config.lawDevelopmentChancePerDay) continue;
    const hasKnowledge = sim.agents.some(
      (a) => a.alive && a.polityId === p.id && (a.knowledge.size > 0 || a.education > 30),
    );
    if (!hasKnowledge) continue;
    const template = LAW_TEMPLATES.find((t) => !p.laws.some((l) => l.name === t.name));
    if (!template) continue;
    const law: Law = { id: p.laws.length + 1, ...template, enactedDay: sim.day };
    p.laws.push(law);
    sim.logEvent("law_enacted", `${p.name} enacted "${law.name}"`);
    recordHistory(sim, "law", p.id, `${p.name} enacted "${law.name}"`);
  }
}

/** Laws shape polity behaviour: sharing, conflict damping, crime enforcement. */
function applyLaws(sim: Simulation): void {
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    const sharing = p.laws.some((l) => l.domain === "sharing");
    const conflictLaw = p.laws.some((l) => l.domain === "conflict");
    const propertyLaw = p.laws.some((l) => l.domain === "property");
    const crimeLaw = p.laws.some((l) => l.domain === "crime");

    // Sharing law: the treasury feeds starving members.
    if (sharing) {
      const hungry = sim.agents.filter(
        (a) => a.alive && a.polityId === p.id && a.hunger >= sim.config.hungerSevere,
      );
      for (const a of hungry) {
        const give = Math.min(5, p.treasury.food ?? 0);
        if (give <= 0) break;
        a.hunger = Math.max(0, a.hunger - give);
        p.treasury.food = (p.treasury.food ?? 0) - give;
      }
    }

    // Conflict law: intra-polity groups are pushed toward reconciliation.
    if (conflictLaw) {
      for (const g of sim.groups) {
        if (g.dissolvedDay !== null || g.polityId !== p.id) continue;
        for (const other of sim.groups) {
          if (other === g || other.dissolvedDay !== null || other.polityId !== p.id) continue;
          const rel = g.diplomacy.get(other.id) ?? 0;
          if (rel < 10) g.diplomacy.set(other.id, rel + 1);
        }
      }
    }

    void propertyLaw;
    void crimeLaw;
  }
}

// ---- Crime ----------------------------------------------------------------------

export function crimeDailyPhase(sim: Simulation): void {
  if (sim.config.crimeEnabled !== 1) return;
  for (const a of sim.agents) {
    if (!a.alive) continue;
    const desperate =
      a.hunger >= sim.config.hungerSevere ||
      (a.wealth < 5 && (a.inventory.get("food") ?? 0) === 0);
    if (!desperate) continue;
    if (sim.auxRng() >= sim.config.crimeChancePerDay) continue;
    const victim = findVictim(sim, a);
    if (!victim) continue;
    commitCrime(sim, a, victim);
  }
}

function findVictim(sim: Simulation, criminal: Agent): Agent | null {
  let best: Agent | null = null;
  let bestWealth = 0;
  let checked = 0;
  for (const other of sim.agents) {
    if (other === criminal || !other.alive) continue;
    if (Math.hypot(other.x - criminal.x, other.y - criminal.y) > 6) continue;
    if (++checked > 40) break;
    const worth = other.totalCarried() + other.wealth;
    if (worth > bestWealth) {
      bestWealth = worth;
      best = other;
    }
  }
  if (!best) return null;
  // Need real inequality: the victim must have more than the criminal.
  if (best.totalCarried() + best.wealth <= criminal.totalCarried() + criminal.wealth + 2) return null;
  return best;
}

function commitCrime(sim: Simulation, criminal: Agent, victim: Agent): void {
  const take = Math.min(4, victim.totalCarried());
  const taken = victim.removeResource("food", take);
  if (taken > 0) {
    criminal.inventory.set("food", (criminal.inventory.get("food") ?? 0) + taken);
  }
  const stolenWealth = Math.min(3, victim.wealth);
  victim.wealth -= stolenWealth;
  criminal.wealth += stolenWealth;

  const polity = criminal.polityId !== null ? sim.polities.find((p) => p.id === criminal.polityId) : undefined;
  const enforcement = polity ? polity.laws.some((l) => l.domain === "crime" || l.domain === "property") : false;
const witnesses = (() => {
    let count = 0;
    for (const x of sim.agents) {
      if (count >= 12) break;
      if (x.alive && x !== criminal && x !== victim && Math.hypot(x.x - criminal.x, x.y - criminal.y) <= 6) count++;
    }
    return count;
  })();
  const detectionChance = enforcement ? 0.5 : 0.25 + witnesses * 0.05;

  if (sim.auxRng() < detectionChance) {
    sim.logEvent("crime_detected", `${criminal.describe()} was caught stealing from ${victim.describe()}`, criminal.id, victim.id);
    const penalty = Math.min(6, criminal.totalCarried());
    criminal.removeResource("food", penalty);
    criminal.wealth = Math.max(0, criminal.wealth - penalty);
    const group = sim.groups.find((g) => g.memberIds.has(criminal.id));
    if (group && group.memberIds.size > 2 && sim.auxRng() < 0.3) {
      group.memberIds.delete(criminal.id);
      criminal.groupId = null;
      sim.logEvent("crime_detected", `${criminal.describe()} was exiled from ${group.name}`, criminal.id);
    }
  } else {
    sim.logEvent("crime_committed", `${criminal.describe()} stole from ${victim.describe()}`, criminal.id, victim.id);
  }
}



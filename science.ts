/**
 * science.ts — Phase 9: Science.
 *
 * Science is distinct from knowledge and technology. Knowledge is "what
 * people know", technology is "what people can do" — science is the
 * accumulated, abstract understanding gained through investigation. It is
 * never time-based: a finding needs an educated investigator, the right
 * prior knowledge, skill, and resources to fund the work. Findings unlock
 * new technologies and multiply real effects (cartography -> cheaper travel,
 * engineering -> better building, writing -> wider communication).
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import type { SkillKey } from "./skills.ts";
import { skillLevel } from "./skills.ts";
import { recordHistory } from "./history.ts";

export interface ScienceFindingDef {
  id: string;
  name: string;
  requiresKnowledge: string[];
  requiresEducation: number;
  requiresSkill: { key: SkillKey; min: number };
  /** Wealth needed to fund the investigation. */
  cost: number;
  description: string;
  /** Findings that must already exist for this one to be approachable. */
  requiresScience?: string[];
}

export interface ScienceFinding {
  id: string;
  name: string;
  discoveredDay: number;
  discovererId: number;
  carriers: number;
}

export const SCIENCE_FINDINGS: ScienceFindingDef[] = [
  { id: "counting", name: "Counting", requiresKnowledge: [], requiresEducation: 30, requiresSkill: { key: "trading", min: 10 }, cost: 5, description: "Measuring quantity" },
  { id: "notation", name: "Notation", requiresKnowledge: ["pottery"], requiresEducation: 40, requiresSkill: { key: "crafting", min: 30 }, cost: 8, description: "Recording marks" },
  { id: "geometry", name: "Geometry", requiresKnowledge: ["construction"], requiresEducation: 50, requiresSkill: { key: "building", min: 40 }, cost: 12, description: "Measuring shape" },
  { id: "mathematics", name: "Mathematics", requiresKnowledge: [], requiresEducation: 60, requiresSkill: { key: "trading", min: 40 }, cost: 15, requiresScience: ["counting"], description: "Reasoning about number" },
  { id: "botany", name: "Botany", requiresKnowledge: ["farming"], requiresEducation: 40, requiresSkill: { key: "farming", min: 40 }, cost: 10, description: "Understanding plants" },
  { id: "mechanics", name: "Mechanics", requiresKnowledge: ["construction", "woodcraft"], requiresEducation: 60, requiresSkill: { key: "crafting", min: 50 }, cost: 18, requiresScience: ["geometry"], description: "Understanding force and motion" },
];

const FINDING_BY_ID = new Map(SCIENCE_FINDINGS.map((f) => [f.id, f]));

export function findingById(id: string): ScienceFindingDef | undefined {
  return FINDING_BY_ID.get(id);
}

export function scienceDailyPhase(sim: Simulation): void {
  if (sim.config.scienceEnabled !== 1) return;
  discoverScience(sim);
  applyScienceEffects(sim);
}

function discoverScience(sim: Simulation): void {
  for (const a of sim.agents) {
    if (!a.alive || a.education < 20) continue;
    const candidates = SCIENCE_FINDINGS.filter(
      (f) =>
        !a.science.has(f.id) &&
        (f.requiresScience ?? []).every((s) => a.science.has(s)) &&
        f.requiresKnowledge.every((k) => a.knowledge.has(k)) &&
        a.education >= f.requiresEducation &&
        skillLevel(a.skills, f.requiresSkill.key) >= f.requiresSkill.min &&
        a.wealth >= f.cost,
    );
    if (candidates.length === 0) continue;
    const finding = candidates[Math.floor(sim.auxRng() * candidates.length)]!;
    if (sim.auxRng() >= sim.config.scienceDiscoveryChancePerDay) continue;
    a.science.add(finding.id);
    a.wealth -= finding.cost;
    const carriers = sim.agents.filter((x) => x.alive && x.science.has(finding.id)).length;
    sim.scienceFindings.push({
      id: finding.id,
      name: finding.name,
      discoveredDay: sim.day,
      discovererId: a.id,
      carriers,
    });
    sim.logEvent("science_finding", `${a.describe()} advanced ${finding.name}`, a.id);
    recordHistory(sim, "science", a.id, `${a.describe()} advanced ${finding.name}`);
  }
}

/** Real effects of shared science on the world. */
function applyScienceEffects(sim: Simulation): void {
  for (const a of sim.agents) {
    if (!a.alive) continue;
    // Writing widens communication: people with it stay culturally and
    // linguistically connected and learn a little each day.
    if (a.science.has("notation")) {
      a.education = Math.min(100, a.education + 0.02);
      for (const other of sim.agents) {
        if (other === a || !other.alive) continue;
        if (Math.hypot(a.x - other.x, a.y - other.y) > 12) continue;
        if (other.languages.size > 0 && sim.auxRng() < 0.001) {
          for (const lang of other.languages) a.languages.add(lang);
        }
      }
    }
    // Printing: literate investigators share findings widely.
    if (a.science.has("mathematics")) {
      for (const child of a.children) {
        if (child.alive && child.education < a.education - 20) {
          child.education = Math.min(100, child.education + 0.05);
        }
      }
    }
  }
}

/** How many living people share a scientific finding. */
export function scienceCarriers(sim: Simulation, findingId: string): number {
  let count = 0;
  for (const a of sim.agents) if (a.alive && a.science.has(findingId)) count++;
  return count;
}


/**
 * knowledge.ts — Knowledge, skills practice, teaching and technology (Phase 5).
 *
 * Knowledge is a set of discoverable concepts an agent holds. Nothing is
 * unlocked by a calendar — concepts are discovered when an agent practices
 * its skills enough to stumble on them, spread person-to-person through
 * teaching and social contact, and can genuinely be LOST when the last
 * person who knew them dies without passing them on.
 *
 * Technology is what happens when knowledge + skill meet: an agent who
 * knows the right combination "invents" the technique, and the technique
 * has real consequences elsewhere in the simulation (gathering faster,
 * preserving food, travelling further, surviving disease).
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import { chance, choice } from "./rng.ts";
import type { SkillKey } from "./skills.ts";
import { gainSkill, loseSkill, skillLevel } from "./skills.ts";
import { relationshipStrength } from "./relationships.ts";
import { buildIndex, findNearbyWithin } from "./society.ts";
import { remember } from "./memory.ts";

/** A discoverable knowledge concept. */
export interface KnowledgeConcept {
  id: string;
  name: string;
  domain: SkillKey;
  prerequisites: string[];
  description: string;
}

/** The known knowledge concepts. Deliberately a small, generic set. */
export const KNOWLEDGE_CONCEPTS: KnowledgeConcept[] = [
  { id: "fire_use", name: "Fire Use", domain: "crafting", prerequisites: [], description: "Making and keeping fire" },
  { id: "woodcraft", name: "Woodcraft", domain: "crafting", prerequisites: ["fire_use"], description: "Shaping wood into tools" },
  { id: "stone_working", name: "Stone Working", domain: "crafting", prerequisites: ["fire_use"], description: "Knapping and shaping stone" },
  { id: "food_preservation", name: "Food Preservation", domain: "farming", prerequisites: ["fire_use"], description: "Storing food so it keeps" },
  { id: "farming", name: "Farming", domain: "farming", prerequisites: ["food_preservation"], description: "Growing food deliberately" },
  { id: "effective_gathering", name: "Effective Gathering", domain: "gathering", prerequisites: [], description: "Finding food more reliably" },
  { id: "construction", name: "Construction", domain: "building", prerequisites: ["woodcraft", "stone_working"], description: "Building lasting structures" },
  { id: "navigation", name: "Navigation", domain: "navigation", prerequisites: [], description: "Travelling by landmarks" },
  { id: "medicine", name: "Medicine", domain: "medicine", prerequisites: ["fire_use"], description: "Treating illness and wounds" },
  { id: "pottery", name: "Pottery", domain: "crafting", prerequisites: ["fire_use"], description: "Firing clay into storage" },
];

const CONCEPT_BY_ID = new Map(KNOWLEDGE_CONCEPTS.map((c) => [c.id, c]));

/** A technique that emerges from knowledge + skill combinations. */
export interface TechnologyDef {
  id: string;
  name: string;
  requiresKnowledge: string[];
  minSkills: Partial<Record<SkillKey, number>>;
  description: string;
  /** Science findings that must be known (Phase 9) before this technique. */
  requiresScience?: string[];
  /** Other technologies that must already be held. */
  requiresTechnologies?: string[];
}

export const TECHNOLOGIES: TechnologyDef[] = [
  {
    id: "better_tools",
    name: "Better Tools",
    requiresKnowledge: ["woodcraft", "stone_working"],
    minSkills: { crafting: 30 },
    description: "Stone-and-wood tools that gather faster",
  },
  {
    id: "food_preservation",
    name: "Food Preservation",
    requiresKnowledge: ["food_preservation", "fire_use"],
    minSkills: { farming: 20 },
    description: "Carried food keeps people fed for longer",
  },
  {
    id: "farming",
    name: "Farming",
    requiresKnowledge: ["farming", "food_preservation"],
    minSkills: { farming: 40 },
    description: "Growing food lets you harvest far more",
  },
  {
    id: "navigation",
    name: "Navigation",
    requiresKnowledge: ["navigation"],
    minSkills: { navigation: 30 },
    description: "Travellers know the way and spend less energy",
  },
  {
    id: "medicine",
    name: "Medicine",
    requiresKnowledge: ["medicine", "fire_use"],
    minSkills: { medicine: 30 },
    description: "Sick and injured people recover faster",
  },
  {
    id: "construction",
    name: "Construction",
    requiresKnowledge: ["construction"],
    minSkills: { building: 30 },
    description: "People build homes and settle down",
  },
  {
    id: "metalworking",
    name: "Metalworking",
    requiresKnowledge: ["stone_working", "fire_use"],
    minSkills: { crafting: 50 },
    description: "Metal edges gather far faster",
  },
  // ---- Phase 9: science-dependent technologies ---------------------------------
  {
    id: "writing",
    name: "Writing",
    requiresKnowledge: ["pottery"],
    minSkills: { crafting: 30 },
    requiresScience: ["notation"],
    description: "Recorded words travel and endure",
  },
  {
    id: "cartography",
    name: "Cartography",
    requiresKnowledge: ["navigation"],
    minSkills: { navigation: 30 },
    requiresScience: ["geometry"],
    description: "Mapped lands make travel cheaper",
  },
  {
    id: "engineering",
    name: "Engineering",
    requiresKnowledge: ["construction"],
    minSkills: { building: 50 },
    requiresScience: ["geometry", "mathematics"],
    description: "Measured building raises construction",
  },
  {
    id: "printing",
    name: "Printing",
    requiresKnowledge: ["pottery"],
    minSkills: { crafting: 50 },
    requiresScience: ["mathematics"],
    requiresTechnologies: ["writing"],
    description: "Copies spread knowledge faster",
  },
  {
    id: "machinery",
    name: "Machinery",
    requiresKnowledge: ["construction"],
    minSkills: { crafting: 60 },
    requiresScience: ["mechanics"],
    description: "Machines multiply production",
  },
];

const TECH_BY_ID = new Map(TECHNOLOGIES.map((t) => [t.id, t]));

export function conceptById(id: string): KnowledgeConcept | undefined {
  return CONCEPT_BY_ID.get(id);
}

export function technologyById(id: string): TechnologyDef | undefined {
  return TECH_BY_ID.get(id);
}

/** All concepts an agent is ready to discover (prerequisites satisfied). */
export function discoverableConcepts(agent: Agent): KnowledgeConcept[] {
  return KNOWLEDGE_CONCEPTS.filter(
    (c) => !agent.knowledge.has(c.id) && c.prerequisites.every((p) => agent.knowledge.has(p)),
  );
}

/** All technologies the agent currently meets the requirements for. */
export function reachableTechnologies(agent: Agent): TechnologyDef[] {
  return TECHNOLOGIES.filter(
    (t) =>
      !agent.technologies.has(t.id) &&
      t.requiresKnowledge.every((k) => agent.knowledge.has(k)) &&
      (t.requiresScience ?? []).every((s) => agent.science.has(s)) &&
      (t.requiresTechnologies ?? []).every((tech) => agent.technologies.has(tech)) &&
      Object.entries(t.minSkills).every(([key, min]) => skillLevel(agent.skills, key as SkillKey) >= (min ?? 0)),
  );
}

/** How many living agents currently hold a knowledge concept. */
export function knowledgeCarriers(sim: Simulation, conceptId: string): number {
  let count = 0;
  for (const a of sim.agents) if (a.alive && a.knowledge.has(conceptId)) count++;
  return count;
}

/** How many living agents currently hold a technology. */
export function technologyCarriers(sim: Simulation, techId: string): number {
  let count = 0;
  for (const a of sim.agents) if (a.alive && a.technologies.has(techId)) count++;
  return count;
}

// ---- Per-agent technology effects ------------------------------------------
// These are the *real* consequences of technology. Each returns a multiplier
// applied by the relevant engine module (agent.ts / rules.ts / society.ts).

/** Multiplier on how much a person gathers per tick. */
export function gatherMultiplier(agent: Agent): number {
  let m = 1;
  if (agent.technologies.has("better_tools")) m *= 1.3;
  if (agent.technologies.has("metalworking")) m *= 1.35;
  // Skill itself makes gathering faster — practice compounds.
  m *= 1 + skillLevel(agent.skills, "gathering") / 400;
  return m;
}

/** Multiplier on how much stored food satisfies hunger. */
export function storedFoodMultiplier(agent: Agent): number {
  if (agent.technologies.has("food_preservation")) return 1.3;
  return 1;
}

/** Multiplier on how much ground food a person can harvest into storage. */
export function harvestMultiplier(agent: Agent): number {
  if (agent.technologies.has("farming")) return 1.4;
  return 1;
}

/** Multiplier on the energy cost of travelling (navigation makes it cheap). */
export function travelCostMultiplier(agent: Agent): number {
  if (agent.technologies.has("navigation")) return 0.75;
  return 1;
}

/** { healthLossScale, recoveryScale } when sick or diseased. */
export function medicineEffects(agent: Agent): { healthLossScale: number; recoveryScale: number } {
  if (agent.technologies.has("medicine")) return { healthLossScale: 0.65, recoveryScale: 1.6 };
  return { healthLossScale: 1, recoveryScale: 1 };
}

/** Whether this agent has mastered settlement-building (affects migration). */
export function hasConstruction(agent: Agent): boolean {
  return agent.technologies.has("construction");
}

// ---- Daily knowledge phase ---------------------------------------------------

/**
 * Runs one day of the knowledge world:
 *   1. skills grow from what the agent actually did today, decay otherwise
 *   2. practising agents experiment and may discover knowledge
 *   3. knowledge holders teach trusted people nearby
 *   4. agents who meet technology requirements develop them
 */
export function knowledgeDailyPhase(sim: Simulation): void {
  if (sim.config.knowledgeEnabled !== 1) return;
  const index = buildIndex(sim);
  for (const agent of sim.agents) {
    if (!agent.alive) continue;
    practiceSkills(sim, agent);
    experimentForKnowledge(sim, agent);
  }
  for (const agent of sim.agents) {
    if (!agent.alive) continue;
    tryTeach(sim, agent, index);
    developTechnologies(sim, agent);
  }
  checkKnowledgeAndTechLoss(sim);
}

/** Converts today's activities into skill gains, and applies skill decay. */
function practiceSkills(sim: Simulation, agent: Agent): void {
  const { config } = sim;
  for (const [key, count] of Object.entries(agent.dailyPractice) as [SkillKey, number][]) {
    gainSkill(agent.skills, key, Math.min(count, 5) * config.skillGainPerDay);
  }
  // A little decay keeps unused skills from ratcheting to max forever.
  for (const key of Object.keys(agent.skills) as SkillKey[]) {
    loseSkill(agent.skills, key, config.skillDecayPerDay);
  }
}

/** An agent experiments in the domains it practises; success discovers a concept. */
function experimentForKnowledge(sim: Simulation, agent: Agent): void {
  const { config } = sim;
  const domains = Object.keys(agent.dailyPractice) as SkillKey[];
  // Even a resting agent occasionally experiments in its strongest domain.
  if (domains.length === 0) {
    let best: SkillKey | null = null;
    let bestValue = 0;
    for (const [key, value] of Object.entries(agent.skills) as [SkillKey, number][]) {
      if (value > bestValue) {
        bestValue = value;
        best = key;
      }
    }
    if (best) domains.push(best);
  }
  for (const domain of domains) {
    const ready = discoverableConcepts(agent).filter((c) => c.domain === domain);
    if (ready.length === 0) continue;
    const skill = skillLevel(agent.skills, domain);
    const energyFactor = 0.5 + agent.energy / 200;
    const probability = config.knowledgeDiscoveryChancePerDay * (0.5 + skill / 100) * energyFactor;
    if (!chance(sim.rng, Math.min(1, probability))) continue;
    const concept = choice(sim.rng, ready);
    agent.knowledge.add(concept.id);
    gainSkill(agent.skills, domain, 2);
    remember(
      agent,
      { type: "knowledge", importance: 70, relatedAgentId: null, description: `Discovered ${concept.name}` },
      sim.day,
      config,
    );
    sim.logEvent(
      "knowledge_discovered",
      `${agent.describe()} discovered ${concept.name}`,
      agent.id,
    );
  }
}

/** A knowledge holder may teach one nearby trusted person one concept. */
function tryTeach(sim: Simulation, agent: Agent, index: Map<string, Agent[]>): void {
  const { config } = sim;
  if (agent.knowledge.size === 0) return;
  if (!chance(sim.rng, config.knowledgeTeachingChancePerDay)) return;

  const candidates = findNearbyWithin(sim, agent, index, config.relationshipInteractionRange).filter(
    (other) =>
      other.alive &&
      !other.isChild(config) &&
      relationshipStrength(other, agent.id) >= config.groupBondThreshold * 0.6,
  );
  if (candidates.length === 0) return;

  // Prefer teaching an own child, then a trusted friend.
  candidates.sort((a, b) => {
    const own = (x: Agent) => (agent.children.includes(x) ? 1 : 0);
    return own(b) - own(a) || relationshipStrength(b, agent.id) - relationshipStrength(a, agent.id);
  });
  const student = candidates[0]!;
  const teachable = [...agent.knowledge].filter(
    (c) => !student.knowledge.has(c) && conceptById(c),
  );
  if (teachable.length === 0) return;

  const conceptId = choice(sim.rng, teachable);
  const concept = conceptById(conceptId)!;
  const success =
    0.4 +
    skillLevel(agent.skills, concept.domain) / 300 +
    skillLevel(student.skills, concept.domain) / 300 +
    relationshipStrength(student, agent.id) / 200;

  // Teaching costs the teacher energy and a little time.
  agent.energy = Math.max(0, agent.energy - 4);
  if (!chance(sim.rng, Math.min(1, success))) {
    student.dailyPractice[concept.domain] = (student.dailyPractice[concept.domain] ?? 0) + 1;
    return;
  }

  student.knowledge.add(conceptId);
  gainSkill(student.skills, concept.domain, 2);
  remember(
    student,
    { type: "knowledge", importance: 50, relatedAgentId: agent.id, description: `Learned ${concept.name} from ${agent.describe()}` },
    sim.day,
    config,
  );
  sim.logEvent(
    "knowledge_taught",
    `${agent.describe()} taught ${student.describe()} ${concept.name}`,
    agent.id,
    student.id,
  );
}

/** Develops a technology the agent now qualifies for (real consequences follow). */
function developTechnologies(sim: Simulation, agent: Agent): void {
  const { config } = sim;
  const reachable = reachableTechnologies(agent);
  if (reachable.length === 0) return;
  if (!chance(sim.rng, Math.min(1, config.technologyDevelopChancePerDay))) return;
  const tech = choice(sim.rng, reachable);
  agent.technologies.add(tech.id);
  remember(
    agent,
    { type: "technology", importance: 90, relatedAgentId: null, description: `Developed ${tech.name}` },
    sim.day,
    config,
  );
  sim.logEvent("technology_developed", `${agent.describe()} developed ${tech.name}`, agent.id);
}

/** Runs rarely (once per year) and logs knowledge/technology that died out.
 *  Loss tracking lives on the Simulation so restarts in the same process
 *  stay reproducible (a module-level set would only log each loss once). */
export function checkKnowledgeAndTechLoss(sim: Simulation): void {
  for (const concept of KNOWLEDGE_CONCEPTS) {
    if (knowledgeCarriers(sim, concept.id) === 0 && !sim.knowledgeLossLogged.has(concept.id)) {
      sim.knowledgeLossLogged.add(concept.id);
      sim.logEvent(
        "knowledge_lost",
        `${concept.name} was lost — nobody alive knows it`,
        undefined,
      );
    }
  }
  for (const tech of TECHNOLOGIES) {
    if (technologyCarriers(sim, tech.id) === 0 && !sim.techLossLogged.has(tech.id)) {
      sim.techLossLogged.add(tech.id);
      sim.logEvent("technology_lost", `${tech.name} was lost — nobody alive can reproduce it`, undefined);
    }
  }
}

/** Count of distinct knowledge concepts held by any living agent. */
export function livingKnowledgeCount(sim: Simulation): number {
  const seen = new Set<string>();
  for (const a of sim.agents) if (a.alive) for (const c of a.knowledge) seen.add(c);
  return seen.size;
}

/** Count of distinct technologies held by any living agent. */
export function livingTechnologyCount(sim: Simulation): number {
  const seen = new Set<string>();
  for (const a of sim.agents) if (a.alive) for (const t of a.technologies) seen.add(t);
  return seen.size;
}
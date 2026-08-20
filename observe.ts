/**
 * observe.ts — The observer-facing exposure layer of the simulation engine.
 *
 * This is the boundary the viewer (Phase 2.5/2.6) is built against. It is a
 * set of PURE READS of simulation state: snapshots, statistics, agent
 * details, metrics and results. It never decides outcomes and it consumes
 * no randomness, so observing can never disturb determinism.
 *
 * The UI only ever consumes this module's output. All decisions about
 * eating, moving, reproducing, relationship formation and death stay in
 * the engine (agent.ts, rules.ts, society.ts).
 */

import type { Config } from "./config.ts";
import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import type { World } from "./world.ts";
import { populationByRegion } from "./regions.ts";
import { regionKeyOf, regionCenter } from "./regions.ts";
import type { WeatherType } from "./weather-types.ts";
import type { DisasterType } from "./disasters.ts";
import { livingKnowledgeCount, livingTechnologyCount, conceptById, technologyById } from "./knowledge.ts";
import { infectedCount } from "./disease.ts";
import type { ConflictStage } from "./conflict.ts";
import type { DayRow } from "./stats.ts";

/** Numeric codes for weather types (drives the weather overlay). */
export const WEATHER_CODE: Record<WeatherType, number> = {
  clear: 0,
  cloudy: 1,
  rain: 2,
  storm: 3,
  heat: 4,
  cold: 5,
};

/** Numeric codes for disaster types (drives the disaster overlay). */
export const DISASTER_CODE: Record<DisasterType, number> = {
  flood: 0,
  drought: 1,
  wildfire: 2,
  storm: 3,
  earthquake: 4,
};

/** Numeric codes for the visual state of an agent (drives icons/colors). */
export const AGENT_STATE = {
  dead: 0,
  wander: 1,
  seekFood: 2,
  eat: 3,
  rest: 4,
  followParent: 5,
  withFamily: 6,
  gather: 7,
  travel: 8,
  trade: 9,
} as const;

/** A compact per-agent record: [x, y, flags]. */
export interface AgentRecord {
  x: number;
  y: number;
  /** Bitfield: 0 alive, 1 sick, 2 resting, 3 child, 4 partner, 5 female, 6-9 state code, 10 diseased. */
  flags: number;
}

/** Live aggregate statistics (not the per-day DayRow — a live read). */
export interface LiveStats {
  population: number;
  living: number;
  dead: number;
  birthsTotal: number;
  deathsTotal: number;
  children: number;
  adults: number;
  elders: number;
  partners: number;
  families: number;
  sick: number;
  food: number;
  generations: number;
  avgAge: number;
  avgHealth: number;
  avgHunger: number;
  avgEnergy: number;
  // ---- Phase 3 -------------------------------------------------------------
  /** Total wood remaining in the world. */
  wood: number;
  /** Total stone remaining in the world. */
  stone: number;
  /** Total trades completed across the whole run. */
  trades: number;
  /** Total migrations decided across the whole run. */
  migrations: number;
  /** People currently travelling toward a migration target. */
  migrating: number;
  /** Currently active settlements. */
  settlements: number;
  /** Population cluster statistics from the region grid. */
  clusters: { count: number; largest: number; avg: number; concentration: number };
  // ---- Phase 4 -------------------------------------------------------------
  /** Currently active groups. */
  groups: number;
  /** Currently active (unresolved) conflicts. */
  conflicts: number;
  /** Living people who belong to a group. */
  inGroups: number;
  // ---- Phase 5 -------------------------------------------------------------
  /** Languages that have ever taken shape. */
  languages: number;
  /** Distinct knowledge concepts held by anyone alive. */
  knowledge: number;
  /** Distinct technologies held by anyone alive. */
  technologies: number;
  /** Agents practising a trade/skill domain today. */
  specialists: number;
  // ---- Phase 6 -------------------------------------------------------------
  /** People currently ill with a disease. */
  infected: number;
  /** Active disasters right now. */
  disasters: number;
  // ---- Phase 7 ---------------------------------------------------------------
  /** Active polities. */
  polities: number;
  /** Active civilizations. */
  civilizations: number;
  /** Active wars. */
  wars: number;
  /** Active infrastructure. */
  infrastructure: number;
  // ---- Phase 8 ---------------------------------------------------------------
  /** Cultures that ever emerged. */
  cultures: number;
  /** Belief systems that ever emerged. */
  beliefs: number;
  /** Dynasties that ever formed. */
  dynasties: number;
  // ---- Phase 9 ---------------------------------------------------------------
  /** Currencies ever minted. */
  currencies: number;
  /** Science findings ever recorded. */
  scienceFindings: number;
  // ---- Phase 10 ---------------------------------------------------------------
  /** Historical figures ever remembered. */
  figures: number;
}

/** A single world snapshot (one compact frame for the viewer). */
export interface Snapshot {
  tick: number;
  day: number;
  year: number;
  hour: number;
  stats: LiveStats;
  /** Flat array: [x0,y0,flags0, x1,y1,flags1, ...]. Index maps to agent id. */
  agents: number[];
  /** Food cells changed since the last drain: [[x,y,value], ...]. */
  foodChanges: [number, number, number][];
  /** Resource node quantity changes since the last drain: [[id,type,qty], ...]. */
  resourceChanges: [number, string, number][];
  /** Compact settlement list for the viewer: [[id,x,y,population], ...]. */
  settlements: [number, number, number, number][];
  // ---- Phase 4 -------------------------------------------------------------
  /** Active groups for the viewer: [[id,x,y,members], ...]. */
  groups: [number, number, number, number][];
  /** Active conflicts: [[id,x,y,stage], ...]. */
  conflicts: [number, number, number, number][];
  // ---- Phase 6 -------------------------------------------------------------
  /** Weather regions: [[x,y,typeCode], ...] for the weather overlay. */
  weather: [number, number, number][];
  /** Active disasters: [[x,y,typeCode], ...] for the disaster overlay. */
  disasters: [number, number, number][];
  /** Drought regions: [[x,y], ...] for the drought overlay. */
  drought: [number, number][];
  // ---- Phase 7-10 ------------------------------------------------------------
  /** Active polities: [[id,x,y,population], ...]. */
  polities: [number, number, number, number][];
  /** Active civilizations: [[id,x,y,population], ...]. */
  civilizations: [number, number, number, number][];
  /** Active wars: [[id,x,y,days], ...]. */
  wars: [number, number, number, number][];
  /** Active infrastructure: [[typeCode,x,y], ...]. */
  infrastructure: [number, number, number][];
  /** Cultures: [[id,x,y,members], ...]. */
  cultures: [number, number, number, number][];
}

/** A metric bag used by run-until conditions and results. */
export interface Metrics {
  population: number;
  populationTotal: number;
  year: number;
  day: number;
  births: number;
  deaths: number;
  generations: number;
  food: number;
  sick: number;
  children: number;
  adults: number;
  elders: number;
  partners: number;
  families: number;
  // ---- Phase 3 -------------------------------------------------------------
  wood: number;
  stone: number;
  trades: number;
  migrations: number;
  settlements: number;
  // ---- Phase 4 -------------------------------------------------------------
  groups: number;
  conflicts: number;
  // ---- Phase 5 -------------------------------------------------------------
  languages: number;
  knowledge: number;
  technologies: number;
  // ---- Phase 6 -------------------------------------------------------------
  infected: number;
  disasters: number;
  // ---- Phase 7-10 ------------------------------------------------------------
  civilizations: number;
  polities: number;
  wars: number;
  cultures: number;
  beliefs: number;
  currencies: number;
}

/** Full detail for one agent (family, traits, relationships, memories). */
export interface AgentDetail {
  id: number;
  sex: string;
  stage: string;
  age: number;
  health: number;
  hunger: number;
  energy: number;
  position: { x: number; y: number };
  status: string;
  sick: boolean;
  alive: boolean;
  generation: number;
  parents: { id: number; label: string; age: number; alive: boolean }[];
  partner: { id: number; label: string; age: number; alive: boolean } | null;
  children: { id: number; label: string; age: number; alive: boolean }[];
  traits: { health: number; hungerResistance: number; movement: number; energy: number; fertility: number };
  relationships: { agentId: number; type: string; strength: number }[];
  memories: { day: number; type: string; importance: number; description: string }[];
  // ---- Phase 3 -------------------------------------------------------------
  /** Carried resources: { type: quantity }. */
  inventory: { type: string; quantity: number }[];
  /** Where the person is travelling to, if migrating. */
  migration: { x: number; y: number } | null;
  /** Coarse region the person currently occupies ("rx,ry"). */
  region: string;
  /** How many trades this person has done with each partner. */
  tradePartners: { agentId: number; trades: number }[];
  // ---- Phase 4 -------------------------------------------------------------
  /** Id of the group this person belongs to, if any. */
  groupId: number | null;
  /** Name of the group this person belongs to, if any. */
  groupName: string | null;
  /** Trust this person holds toward others (top entries). */
  trust: { agentId: number; trust: number }[];
  // ---- Phase 5 -------------------------------------------------------------
  /** Skill levels per domain. */
  skills: { key: string; level: number }[];
  /** Knowledge concept names held. */
  knowledge: string[];
  /** Technology names held. */
  technologies: string[];
  /** Languages spoken (names). */
  languages: string[];
  // ---- Phase 6 -------------------------------------------------------------
  /** The disease this person is fighting, if any. */
  disease: { name: string; severity: number; mortality: number } | null;
  /** Disease names this person is immune to. */
  immunities: string[];
  // ---- Phase 7-10 ------------------------------------------------------------
  /** Id and name of the polity this person belongs to, if any. */
  polity: { id: number; name: string } | null;
  /** Id and name of the civilization this person belongs to, if any. */
  civilization: { id: number; name: string } | null;
  /** Id and name of the culture this person carries, if any. */
  culture: { id: number; name: string } | null;
  /** Id and name of the belief system this person follows, if any. */
  belief: { id: number; name: string } | null;
  /** Derived social class. */
  socialClass: string;
  /** Personal wealth and property. */
  wealth: number;
  property: number;
  education: number;
  savings: number;
  debt: number;
  /** Science findings this person holds (names). */
  science: string[];
  /** Id of the dynasty this person belongs to, if any. */
  dynastyId: number | null;
}

export interface DeathCauseBreakdown {
  healthReachedZero: number;
  starvation: number;
  oldAge: number;
  disease: number;
  conflict: number;
}

export interface ExperimentResult {
  durationDays: number;
  durationYears: number;
  initialPopulation: number;
  finalPopulation: number;
  finalLiving: number;
  births: number;
  deaths: number;
  generations: number;
  avgLifespan: number;
  families: number;
  foodRemaining: number;
  deathCauses: DeathCauseBreakdown;
  dominantDeathCause: string;
  // ---- Phase 3 -------------------------------------------------------------
  /** Total trades completed. */
  trades: number;
  /** Total migrations decided. */
  migrations: number;
  /** Settlements ever formed. */
  settlementFormations: number;
  /** Settlements observed to disperse. */
  settlementDissolutions: number;
  /** Currently active settlements. */
  settlements: number;
  /** Resource units remaining in the world at the end. */
  resourcesRemaining: { wood: number; stone: number };
  // ---- Phase 4 -------------------------------------------------------------
  /** Groups that ever formed. */
  groupFormations: number;
  /** Groups dissolved over the run. */
  groupDissolutions: number;
  /** Currently active groups. */
  groups: number;
  /** Active (unresolved) conflicts at the end. */
  conflicts: number;
  // ---- Phase 5 -------------------------------------------------------------
  /** Distinct knowledge concepts held at the end. */
  knowledge: number;
  /** Distinct technologies held at the end. */
  technologies: number;
  /** Languages that ever formed. */
  languages: number;
  // ---- Phase 6 -------------------------------------------------------------
  /** Disease outbreaks detected over the run. */
  diseaseOutbreaks: number;
  /** Disasters that ended over the run. */
  disasterEvents: number;
  // ---- Phase 7-10 ------------------------------------------------------------
  civilizations: number;
  polities: number;
  wars: number;
  cultures: number;
  beliefs: number;
  currencies: number;
  dynasties: number;
  figures: number;
  scienceFindings: number;
  historyEntries: number;
  snapshots: number;
}

/** One point on the timeline chart (downsampled day log). */
export interface SeriesPoint {
  day: number;
  population: number;
  food: number;
  birthsToday: number;
  deathsToday: number;
  wood: number;
  stone: number;
  tradesToday: number;
  groups: number;
  conflictCount: number;
  knowledge: number;
  infected: number;
  // ---- Phase 7-10 ------------------------------------------------------------
  civilizations: number;
  polities: number;
  wars: number;
  cultures: number;
  currencies: number;
}

// ---- Agent visual state ---------------------------------------------------

/**
 * The visual state code of an agent, derived purely from its state (mirrors
 * `stats.describeStatus` and `agent.decideMove`). Consumes no randomness.
 */
export function agentStateCode(agent: Agent, world: World, config: Config): number {
  if (!agent.alive) return AGENT_STATE.dead;
  if (agent.hunger >= config.hungerEatThreshold && world.foodAt(agent.x, agent.y) > 0)
    return AGENT_STATE.eat;
  if (agent.hunger >= config.hungerSevere) return AGENT_STATE.seekFood;
  if (agent.isChild(config)) {
    const parent = agent.nearestLivingParent();
    if (parent) {
      const d = Math.abs(parent.x - agent.x) + Math.abs(parent.y - agent.y);
      return d > config.childFollowRange ? AGENT_STATE.followParent : AGENT_STATE.withFamily;
    }
  }
  if (agent.energy <= config.energyLow) return AGENT_STATE.rest;
  if (agent.migrationTarget) return AGENT_STATE.travel;
  if (agent.gatherTargetId !== null) {
    const node = world.getResource(agent.gatherTargetId);
    if (node && node.quantity > 0) return AGENT_STATE.gather;
  }
  return AGENT_STATE.wander;
}

/** Packs an agent into the compact [x, y, flags] record. */
export function agentRecord(agent: Agent, world: World, config: Config): AgentRecord {
  const state = agentStateCode(agent, world, config);
  let flags = 0;
  if (agent.alive) flags |= 1;
  if (agent.sick) flags |= 2;
  if (agent.resting) flags |= 4;
  if (agent.isChild(config)) flags |= 8;
  if (agent.partner) flags |= 16;
  if (agent.sex === "female") flags |= 32;
  if (agent.disease) flags |= 1024;
  flags |= state << 6;
  return { x: agent.x, y: agent.y, flags };
}

/** Human label for a state code (used by the inspector). */
export function stateLabel(code: number): string {
  switch (code) {
    case AGENT_STATE.dead: return "Dead";
    case AGENT_STATE.wander: return "Wandering";
    case AGENT_STATE.seekFood: return "Searching for food";
    case AGENT_STATE.eat: return "Eating";
    case AGENT_STATE.rest: return "Resting";
    case AGENT_STATE.followParent: return "Following parent";
    case AGENT_STATE.withFamily: return "With family";
    case AGENT_STATE.gather: return "Gathering";
    case AGENT_STATE.travel: return "Travelling";
    case AGENT_STATE.trade: return "Trading";
    default: return "Unknown";
  }
}

// ---- Stats / metrics ------------------------------------------------------

/** Live statistics over the current simulation state. */
export function liveStats(sim: Simulation): LiveStats {
  const { agents, config, world } = sim;
  const living = agents.filter((a) => a.alive);
  const avg = (pick: (a: Agent) => number) =>
    living.length === 0 ? 0 : living.reduce((sum, a) => sum + pick(a), 0) / living.length;
  const adults = living.filter((a) => a.isAdult(config));
  const clusters = clusterStats(sim);
  const activeGroups = sim.groups.filter((g) => g.dissolvedDay === null);
  const inGroups = living.filter((a) => a.groupId !== null).length;
  const specialists = living.filter((a) => Object.keys(a.dailyPractice).length > 0).length;
  return {
    population: agents.length,
    living: living.length,
    dead: agents.length - living.length,
    birthsTotal: sim.totalBirths,
    deathsTotal: sim.totalDeaths,
    children: living.filter((a) => a.isChild(config)).length,
    adults: adults.filter((a) => !a.isElder(config)).length,
    elders: living.filter((a) => a.isElder(config)).length,
    partners: living.filter((a) => a.partner).length,
    families: living.filter((a) => a.children.length > 0).length,
    sick: living.filter((a) => a.sick).length,
    food: world.totalFood(),
    generations: living.length ? Math.max(...living.map((a) => a.generation)) : 0,
    avgAge: avg((a) => a.age),
    avgHealth: avg((a) => a.health),
    avgHunger: avg((a) => a.hunger),
    avgEnergy: avg((a) => a.energy),
    wood: world.totalResource("wood"),
    stone: world.totalResource("stone"),
    trades: sim.tradeCount,
    migrations: sim.migrationsTotal,
    migrating: living.filter((a) => a.migrationTarget).length,
    settlements: sim.activeSettlements(),
    clusters,
    groups: activeGroups.length,
    conflicts: sim.conflicts.filter((c) => c.stage !== "resolved").length,
    inGroups,
    languages: sim.languages.length,
    knowledge: livingKnowledgeCount(sim),
    technologies: livingTechnologyCount(sim),
    specialists,
    infected: infectedCount(sim),
    disasters: world.activeDisasters.filter((d) => d.endedDay === null).length,
    polities: sim.polities.filter((p) => p.collapseDay === null).length,
    civilizations: sim.civilizations.filter((c) => c.collapseDay === null).length,
    wars: sim.wars.filter((w) => w.endDay === null).length,
    infrastructure: sim.infrastructure.filter((i) => i.dissolvedDay === null).length,
    cultures: sim.cultures.length,
    beliefs: sim.beliefs.length,
    dynasties: sim.dynasties.length,
    currencies: sim.currencies.length,
    scienceFindings: sim.scienceFindings.length,
    figures: sim.figures.length,
  };
}

/**
 * Population clustering statistics from the region grid: how many distinct
 * clusters exist (regions with people), the largest, the average and the
 * concentration (share of all living people in the largest cluster).
 */
export function clusterStats(sim: Simulation): { count: number; largest: number; avg: number; concentration: number } {
  const size = sim.config.migrationRegionSize;
  const pop = populationByRegion(sim.agents, size);
  const counts = [...pop.values()];
  const living = sim.agents.filter((a) => a.alive).length;
  if (counts.length === 0) return { count: 0, largest: 0, avg: 0, concentration: 0 };
  const largest = Math.max(...counts);
  return {
    count: counts.length,
    largest,
    avg: counts.reduce((s, c) => s + c, 0) / counts.length,
    concentration: living > 0 ? largest / living : 0,
  };
}

/** A metric bag for run-until conditions and results. */
export function metrics(sim: Simulation): Metrics {
  const s = liveStats(sim);
  return {
    population: s.living,
    populationTotal: s.population,
    year: sim.year,
    day: sim.day,
    births: s.birthsTotal,
    deaths: s.deathsTotal,
    generations: s.generations,
    food: s.food,
    sick: s.sick,
    children: s.children,
    adults: s.adults,
    elders: s.elders,
    partners: s.partners,
    families: s.families,
    wood: s.wood,
    stone: s.stone,
    trades: s.trades,
    migrations: s.migrations,
    settlements: s.settlements,
    groups: s.groups,
    conflicts: s.conflicts,
    languages: s.languages,
    knowledge: s.knowledge,
    technologies: s.technologies,
    infected: s.infected,
    disasters: s.disasters,
    civilizations: s.civilizations,
    polities: s.polities,
    wars: s.wars,
    cultures: s.cultures,
    beliefs: s.beliefs,
    currencies: s.currencies,
  };
}

// ---- Snapshot -------------------------------------------------------------

/** Builds one compact world snapshot. Drains the food/resource change lists. */
export function buildSnapshot(sim: Simulation): Snapshot {
  const { world, config } = sim;
  const agents: number[] = [];
  for (const agent of sim.agents) {
    const r = agentRecord(agent, world, config);
    agents.push(r.x, r.y, r.flags);
  }
  const settlements: [number, number, number, number][] = [];
  for (const s of sim.settlements) {
    if (s.dissolvedDay !== null) continue;
    settlements.push([s.id, s.x, s.y, s.population]);
  }
  const groups: [number, number, number, number][] = [];
  for (const g of sim.groups) {
    if (g.dissolvedDay !== null || g.memberIds.size === 0) continue;
    groups.push([g.id, Math.round(g.x), Math.round(g.y), g.memberIds.size]);
  }
  const conflicts: [number, number, number, number][] = [];
  for (const c of sim.conflicts) {
    if (c.stage === "resolved") continue;
    conflicts.push([c.id, Math.round(c.location.x), Math.round(c.location.y), stageCode(c.stage)]);
  }
  const weather: [number, number, number][] = [];
  const weatherSize = config.weatherRegionSize;
  for (const [key, state] of world.weather) {
    const center = regionCenter(key, weatherSize);
    weather.push([Math.round(center.x), Math.round(center.y), WEATHER_CODE[state.type]]);
  }
  const disasters: [number, number, number][] = [];
  for (const d of world.activeDisasters) {
    if (d.endedDay !== null) continue;
    disasters.push([d.x, d.y, DISASTER_CODE[d.type]]);
  }
  const drought: [number, number][] = [];
  for (const key of world.disasterRegrow.keys()) {
    const center = regionCenter(key, weatherSize);
    drought.push([Math.round(center.x), Math.round(center.y)]);
  }
  const polities: [number, number, number, number][] = [];
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    polities.push([p.id, Math.round(p.center.x), Math.round(p.center.y), p.population]);
  }
  const civilizations: [number, number, number, number][] = [];
  for (const c of sim.civilizations) {
    if (c.collapseDay !== null) continue;
    civilizations.push([c.id, Math.round(c.center.x), Math.round(c.center.y), c.population]);
  }
  const wars: [number, number, number, number][] = [];
  for (const w of sim.wars) {
    if (w.endDay !== null) continue;
    wars.push([w.id, Math.round(w.location.x), Math.round(w.location.y), sim.day - w.startDay]);
  }
  const infrastructure: [number, number, number][] = [];
  for (const i of sim.infrastructure) {
    if (i.dissolvedDay !== null) continue;
    infrastructure.push([infrastructureCode(i.type), Math.round(i.x), Math.round(i.y)]);
  }
  const cultures: [number, number, number, number][] = [];
  for (const c of sim.cultures) {
    const members = [...c.agentIds]
      .map((id) => sim.agentIndex.get(id))
      .filter((a): a is Agent => a !== undefined && a.alive);
    if (members.length === 0) continue;
    const cx = members.reduce((s, a) => s + a.x, 0) / members.length;
    const cy = members.reduce((s, a) => s + a.y, 0) / members.length;
    cultures.push([c.id, Math.round(cx), Math.round(cy), members.length]);
  }
  return {
    tick: sim.totalTicks,
    day: sim.day,
    year: sim.year,
    hour: sim.hour,
    stats: liveStats(sim),
    agents,
    foodChanges: world.drainFoodChanges().map((c) => [c.x, c.y, c.value] as [number, number, number]),
    resourceChanges: world.drainResourceChanges().map((c) => [c.id, c.type, c.quantity] as [number, string, number]),
    settlements,
    groups,
    conflicts,
    weather,
    disasters,
    drought,
    polities,
    civilizations,
    wars,
    infrastructure,
    cultures,
  };
}

/** Numeric stage code for a conflict (drives the conflict overlay). */
function stageCode(stage: ConflictStage): number {
  switch (stage) {
    case "tension": return 0;
    case "dispute": return 1;
    case "threat": return 2;
    case "confrontation": return 3;
    case "resolved": return 4;
  }
}

/** Numeric code for an infrastructure type (drives the infrastructure overlay). */
function infrastructureCode(type: string): number {
  switch (type) {
    case "road": return 0;
    case "storage": return 1;
    case "well": return 2;
    case "bridge": return 3;
    case "irrigation": return 4;
    default: return 0;
  }
}

// ---- Agent detail ---------------------------------------------------------

/** Full detail of one agent for the inspector. */
export function agentDetail(sim: Simulation, id: number): AgentDetail | null {
  const agent = sim.agents[id];
  if (!agent) return null;
  const label = (a: Agent) => (a.sex === "female" ? "Mother" : "Father");
  const brief = (a: Agent) => ({
    id: a.id,
    label: a.sex === "female" ? "Female" : "Male",
    age: a.age,
    alive: a.alive,
  });
  const tradePartners = [...agent.tradeCounts.entries()]
    .map(([agentId, trades]) => ({ agentId, trades }))
    .sort((a, b) => b.trades - a.trades)
    .slice(0, 8);
  const group = agent.groupId !== null ? sim.groups.find((g) => g.id === agent.groupId) : null;
  const skills = (Object.keys(agent.skills) as (keyof typeof agent.skills)[])
    .map((key) => ({ key, level: Math.round(agent.skills[key]) }))
    .sort((a, b) => b.level - a.level);
  const trust = [...agent.trust.entries()]
    .map(([agentId, t]) => ({ agentId, trust: Math.round(t) }))
    .sort((a, b) => b.trust - a.trust)
    .slice(0, 8);
  return {
    id: agent.id,
    sex: agent.sex,
    stage: agent.ageStage(sim.config),
    age: agent.age,
    health: agent.health,
    hunger: agent.hunger,
    energy: agent.energy,
    position: { x: agent.x, y: agent.y },
    status: stateLabel(agentStateCode(agent, sim.world, sim.config)),
    sick: agent.sick,
    alive: agent.alive,
    generation: agent.generation,
    parents: agent.parents.map((p) => ({ id: p.id, label: label(p), age: p.age, alive: p.alive })),
    partner: agent.partner ? brief(agent.partner) : null,
    children: agent.children.map((c) => ({ id: c.id, label: c.sex, age: c.age, alive: c.alive })),
    traits: { ...agent.traits },
    relationships: [...agent.relationships]
      .sort((a, b) => b.strength - a.strength)
      .map((r) => ({ agentId: r.agentId, type: r.type, strength: Math.round(r.strength) })),
    memories: agent.memories
      .slice(-8)
      .reverse()
      .map((m) => ({ day: m.day, type: m.type, importance: m.importance, description: m.description })),
    inventory: [...agent.inventory.entries()]
      .filter(([, qty]) => qty > 0)
      .map(([type, quantity]) => ({ type, quantity: Math.round(quantity) })),
    migration: agent.migrationTarget,
    region: regionLabel(sim, agent.x, agent.y),
    tradePartners,
    groupId: agent.groupId,
    groupName: group?.name ?? null,
    trust,
    skills,
    knowledge: [...agent.knowledge]
      .map((cid) => conceptById(cid)?.name ?? cid),
    technologies: [...agent.technologies]
      .map((tid) => technologyById(tid)?.name ?? tid),
    languages: [...agent.languages].map((langId) => {
      const l = sim.languages.find((x) => x.id === langId);
      return l?.name ?? `Language #${langId}`;
    }),
    disease: agent.disease
      ? {
          name: agent.disease.def.name,
          severity: Math.round(agent.disease.def.severity * 10) / 10,
          mortality: Math.round(agent.disease.def.mortality * 100),
        }
      : null,
    immunities: [...agent.immunities].map((id2) => diseaseName(sim, id2)),
    polity:
      agent.polityId !== null
        ? { id: agent.polityId, name: sim.polities.find((p) => p.id === agent.polityId)?.name ?? `Polity #${agent.polityId}` }
        : null,
    civilization:
      agent.civilizationId !== null
        ? { id: agent.civilizationId, name: sim.civilizations.find((c) => c.id === agent.civilizationId)?.name ?? `Civilization #${agent.civilizationId}` }
        : null,
    culture:
      agent.cultureId !== null
        ? { id: agent.cultureId, name: sim.cultures.find((c) => c.id === agent.cultureId)?.name ?? `Culture #${agent.cultureId}` }
        : null,
    belief:
      agent.beliefId !== null
        ? { id: agent.beliefId, name: sim.beliefs.find((b) => b.id === agent.beliefId)?.name ?? `Belief #${agent.beliefId}` }
        : null,
    socialClass: agent.socialClass,
    wealth: Math.round(agent.wealth * 10) / 10,
    property: Math.round(agent.property * 10) / 10,
    education: Math.round(agent.education),
    savings: Math.round(agent.savings * 10) / 10,
    debt: Math.round(agent.debt * 10) / 10,
    science: [...agent.science],
    dynastyId: agent.dynastyId,
  };
}

function diseaseName(sim: Simulation, id: string): string {
  const def = sim.diseases.find((d) => d.id === id);
  return def?.name ?? id;
}

// ---- Results ---------------------------------------------------------------

/** Coarse region label ("rx,ry") for the inspector. */
export function regionLabel(sim: Simulation, x: number, y: number): string {
  const size = sim.config.migrationRegionSize;
  return `${Math.floor(x / size)},${Math.floor(y / size)}`;
}

/** Breaks down deaths by cause from the structured event records. */
export function deathCauses(sim: Simulation): DeathCauseBreakdown {
  const out: DeathCauseBreakdown = { healthReachedZero: 0, starvation: 0, oldAge: 0, disease: 0, conflict: 0 };
  for (const e of sim.eventRecords) {
    if (e.type !== "death") continue;
    if (e.message.includes("starvation")) out.starvation++;
    else if (e.message.includes("old age")) out.oldAge++;
    else if (e.message.includes("disease")) out.disease++;
    else if (e.message.includes("conflict")) out.conflict++;
    else out.healthReachedZero++;
  }
  return out;
}

/** The summary shown when an experiment ends — all real simulation data. */
export function experimentResult(sim: Simulation, initialPopulation: number): ExperimentResult {
  const causes = deathCauses(sim);
  const causesList: [string, number][] = [
    ["starvation", causes.starvation],
    ["accumulated hardship (sickness, hunger, exhaustion)", causes.healthReachedZero],
    ["old age", causes.oldAge],
    ["disease", causes.disease],
    ["conflict", causes.conflict],
  ];
  const dominant = causesList.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const deadAges = sim.agents.filter((a) => !a.alive).map((a) => a.age);
  const avgLifespan = deadAges.length
    ? deadAges.reduce((s, a) => s + a, 0) / deadAges.length
    : 0;
  const living = sim.agents.filter((a) => a.alive);
  const ticksPerDay = sim.config.ticksPerDay;
  const daysPerYear = sim.config.daysPerYear;
  const activeSettlements = sim.settlements.filter((s) => s.dissolvedDay === null).length;
  return {
    durationDays: sim.totalTicks / ticksPerDay,
    durationYears: sim.totalTicks / ticksPerDay / daysPerYear,
    initialPopulation,
    finalPopulation: sim.agents.length,
    finalLiving: living.length,
    births: sim.totalBirths,
    deaths: sim.totalDeaths,
    generations: sim.agents.length ? Math.max(...sim.agents.map((a) => a.generation)) : 0,
    avgLifespan,
    families: living.filter((a) => a.children.length > 0).length,
    foodRemaining: sim.world.totalFood(),
    deathCauses: causes,
    dominantDeathCause: dominant,
    trades: sim.tradeCount,
    migrations: sim.migrationsTotal,
    settlementFormations: sim.settlementFormations,
    settlementDissolutions: sim.settlementDissolutions,
    settlements: activeSettlements,
    resourcesRemaining: { wood: sim.world.totalResource("wood"), stone: sim.world.totalResource("stone") },
    groupFormations: sim.groups.length,
    groupDissolutions: sim.groupDissolutions,
    groups: sim.groups.filter((g) => g.dissolvedDay === null).length,
    conflicts: sim.conflicts.filter((c) => c.stage !== "resolved").length,
    knowledge: livingKnowledgeCount(sim),
    technologies: livingTechnologyCount(sim),
    languages: sim.languages.length,
    diseaseOutbreaks: sim.diseaseOutbreaks,
    disasterEvents: sim.disasterEvents,
    civilizations: sim.civilizations.length,
    polities: sim.polities.length,
    wars: sim.wars.length,
    cultures: sim.cultures.length,
    beliefs: sim.beliefs.length,
    currencies: sim.currencies.length,
    dynasties: sim.dynasties.length,
    figures: sim.figures.length,
    scienceFindings: sim.scienceFindings.length,
    historyEntries: sim.history.length,
    snapshots: sim.historySnapshots.length,
  };
}

/** Downsampled timeline from the day log for the results chart. */
export function timelineSeries(sim: Simulation, maxPoints = 160): SeriesPoint[] {
  const log = sim.dailyLog;
  if (log.length === 0) return [];
  const point = (r: DayRow): SeriesPoint => ({
    day: r.day,
    population: r.living,
    food: r.availableFood,
    birthsToday: r.birthsToday,
    deathsToday: r.deathsToday,
    wood: r.wood,
    stone: r.stone,
    tradesToday: r.tradesToday,
    groups: r.groups,
    conflictCount: r.conflictCount,
    knowledge: r.knowledge,
    infected: r.infected,
    civilizations: r.civilizations,
    polities: r.polities,
    wars: r.wars,
    cultures: r.cultures,
    currencies: r.currencies,
  });
  if (log.length <= maxPoints) {
    return log.map(point);
  }
  const step = Math.ceil(log.length / maxPoints);
  const out: SeriesPoint[] = [];
  for (let i = 0; i < log.length; i += step) out.push(point(log[i]!));
  out.push(point(log[log.length - 1]!));
  return out;
}
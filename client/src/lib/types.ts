/**
 * types.ts — Client-side mirror of the server/observer payloads.
 *
 * These deliberately stay structurally identical to observe.ts / experiment.ts
 * so the client is a pure observer of the authoritative simulation.
 */

// ---- Experiment -----------------------------------------------------------

export type ExperimentStatus = "running" | "paused" | "completed" | "stopped" | "failed";

export interface ExperimentInfo {
  id: string;
  name: string;
  status: ExperimentStatus;
  tick: number;
  day: number;
  year: number;
  hour: number;
  speed: number;
  initialPopulation: number;
  createdAt: number;
  completedAt: number | null;
  conditionTriggered: boolean;
  failure: string | null;
}

// ---- Live stats -----------------------------------------------------------

export interface ClusterStats {
  count: number;
  largest: number;
  avg: number;
  concentration: number;
}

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
  wood: number;
  stone: number;
  trades: number;
  migrations: number;
  migrating: number;
  settlements: number;
  clusters: ClusterStats;
  groups: number;
  conflicts: number;
  inGroups: number;
  languages: number;
  knowledge: number;
  technologies: number;
  specialists: number;
  infected: number;
  disasters: number;
  polities: number;
  civilizations: number;
  wars: number;
  infrastructure: number;
  cultures: number;
  beliefs: number;
  dynasties: number;
  currencies: number;
  scienceFindings: number;
  figures: number;
}

// ---- Snapshot -------------------------------------------------------------

export interface Snapshot {
  tick: number;
  day: number;
  year: number;
  hour: number;
  stats: LiveStats;
  /** Flat: [x0,y0,flags0, x1,y1,flags1, ...]. Index maps to agent id. */
  agents: number[];
  foodChanges: [number, number, number][];
  resourceChanges: [number, string, number][];
  settlements: [number, number, number, number][]; // [id,x,y,pop]
  groups: [number, number, number, number][]; // [id,x,y,members]
  conflicts: [number, number, number, number][]; // [id,x,y,stage]
  weather: [number, number, number][]; // [x,y,typeCode]
  disasters: [number, number, number][]; // [x,y,typeCode]
  drought: [number, number][];
  polities: [number, number, number, number][]; // [id,x,y,pop]
  civilizations: [number, number, number, number][]; // [id,x,y,pop]
  wars: [number, number, number, number][]; // [id,x,y,days]
  infrastructure: [number, number, number][]; // [typeCode,x,y]
  cultures: [number, number, number, number][]; // [id,x,y,members]
}

// ---- Agent -----------------------------------------------------------------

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
  inventory: { type: string; quantity: number }[];
  migration: { x: number; y: number } | null;
  region: string;
  tradePartners: { agentId: number; trades: number }[];
  groupId: number | null;
  groupName: string | null;
  trust: { agentId: number; trust: number }[];
  skills: { key: string; level: number }[];
  knowledge: string[];
  technologies: string[];
  languages: string[];
  disease: { name: string; severity: number; mortality: number } | null;
  immunities: string[];
  polity: { id: number; name: string } | null;
  civilization: { id: number; name: string } | null;
  culture: { id: number; name: string } | null;
  belief: { id: number; name: string } | null;
  socialClass: string;
  wealth: number;
  property: number;
  education: number;
  savings: number;
  debt: number;
  science: string[];
  dynastyId: number | null;
}

// ---- Events ----------------------------------------------------------------

export type EventType =
  | "birth"
  | "death"
  | "partnership"
  | "interaction"
  | "sick"
  | "recovered"
  | "resource_discovered"
  | "resource_gathered"
  | "resource_depleted"
  | "agent_migrated"
  | "trade_completed"
  | "settlement_detected"
  | "settlement_dissolved"
  | "group_formed"
  | "group_dissolved"
  | "group_split"
  | "group_merged"
  | "group_member_joined"
  | "group_member_left"
  | "governance_decision"
  | "territory_expanded"
  | "territory_lost"
  | "conflict_started"
  | "conflict_escalated"
  | "conflict_casualty"
  | "conflict_resolved"
  | "diplomacy_change"
  | "knowledge_discovered"
  | "knowledge_taught"
  | "knowledge_lost"
  | "technology_developed"
  | "technology_lost"
  | "language_formed"
  | "language_diverged"
  | "season_changed"
  | "climate_changed"
  | "disease_started"
  | "disease_spread"
  | "disease_outbreak"
  | "disease_recovered"
  | "flood_started"
  | "drought_started"
  | "wildfire_started"
  | "storm_started"
  | "earthquake_started"
  | "disaster_ended"
  | "food_shortage"
  | "polity_formed"
  | "polity_expanded"
  | "polity_fragmented"
  | "polity_collapsed"
  | "civilization_founded"
  | "civilization_expanded"
  | "civilization_fragmented"
  | "civilization_collapsed"
  | "war_started"
  | "war_casualty"
  | "war_battle"
  | "war_ended"
  | "infrastructure_built"
  | "city_classified"
  | "culture_founded"
  | "culture_diverged"
  | "belief_formed"
  | "school_founded"
  | "law_enacted"
  | "crime_committed"
  | "crime_detected"
  | "inheritance_transferred"
  | "dynasty_founded"
  | "class_change"
  | "market_price_change"
  | "currency_minted"
  | "loan_granted"
  | "loan_repaid"
  | "loan_defaulted"
  | "tax_collected"
  | "public_spending"
  | "industry_produced"
  | "science_finding"
  | "technology_researched"
  | "technology_lost_research";

export interface EventRecord {
  id: number;
  tick: number;
  day: number;
  type: EventType;
  message: string;
  agentId?: number;
  agentId2?: number;
  relatedEventId?: number;
}

// ---- Terrain ---------------------------------------------------------------

export interface TerrainWorld {
  width: number;
  height: number;
  water: number[]; // 1 = water, 0 = land (row-major)
  food: number[]; // food per cell (row-major)
  resources: { id: number; type: string; x: number; y: number; quantity: number }[];
}

// ---- Results / timeline ----------------------------------------------------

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
  trades: number;
  migrations: number;
  settlementFormations: number;
  settlementDissolutions: number;
  settlements: number;
  resourcesRemaining: { wood: number; stone: number };
  groupFormations: number;
  groupDissolutions: number;
  groups: number;
  conflicts: number;
  knowledge: number;
  technologies: number;
  languages: number;
  diseaseOutbreaks: number;
  disasterEvents: number;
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
  civilizations: number;
  polities: number;
  wars: number;
  cultures: number;
  currencies: number;
}

// ---- Phase 7-10 read models ------------------------------------------------

export interface CivilizationRead {
  id: number;
  name: string;
  foundingDay: number;
  collapseDay: number | null;
  population: number;
  peakPopulation: number;
  center: { x: number; y: number };
  cultureIds: number[];
  languageIds: number[];
  groupIds: number[];
  settlementIds: number[];
  polityIds: number[];
  history: string[];
}

export interface PolityRead {
  id: number;
  name: string;
  type: string;
  foundingDay: number;
  collapseDay: number | null;
  population: number;
  peakPopulation: number;
  center: { x: number; y: number };
  leaderId: number | null;
  cohesion: number;
  administration: number;
  civilizationId: number | null;
  treasury: Record<string, number>;
  laws: string[];
  groupIds: number[];
  settlementIds: number[];
}

export interface WarRead {
  id: number;
  name: string;
  cause: string;
  sideA: string;
  sideB: string;
  startDay: number;
  endDay: number | null;
  casualties: number;
  resourcesConsumed: number;
  territorialChange: number;
  outcome: string | null;
  winner: string | null;
  location: { x: number; y: number };
}

export interface CultureRead {
  id: number;
  name: string;
  foundingDay: number;
  ancestorCultureId: number | null;
  members: number;
  values: string[];
}

export interface BeliefRead {
  id: number;
  name: string;
  cultureId: number | null;
  foundingDay: number;
  tenets: string[];
  followers: number;
  institutionCostPerDay: number;
}

export interface CurrencyRead {
  id: number;
  name: string;
  issuer: string;
  mintedDay: number;
  supply: number;
  value: number;
  stability: number;
  regionKeys: string[];
}

export interface SchoolRead {
  id: number;
  x: number;
  y: number;
  ownerType: string;
  ownerId: number;
  foundedDay: number;
  dissolvedDay: number | null;
}

export interface DynastyRead {
  id: number;
  name: string;
  founderId: number;
  foundingDay: number;
  generations: number;
  members: number;
  totalWealth: number;
}

export interface ConfigSchemaField {
  key: string;
  label: string;
  group: string;
  type: "number" | "percent" | "select";
  min: number;
  max: number;
  step: number;
  default: number | string;
  scale: number;
  runtime: boolean;
  immutable: boolean;
  options?: string[];
  description: string;
}

export interface ConfigSchema {
  groups: { key: string; label: string }[];
  fields: ConfigSchemaField[];
}

// ---- API payload wrappers ---------------------------------------------------

export interface SnapshotPayload {
  snapshot: Snapshot;
  events: EventRecord[];
  food: { entries: { seq: number; changes: [number, number, number][] }[]; foodSeq: number };
  resources: { entries: { seq: number; changes: [number, string, number][] }[]; resourceSeq: number };
  experiment: ExperimentInfo;
}

export interface AgentStateColors {
  dead: string;
  wander: string;
  seekFood: string;
  eat: string;
  rest: string;
  followParent: string;
  withFamily: string;
  gather: string;
  travel: string;
  trade: string;
}

/** Bit flags in the compact agent record. Mirrors observe.ts agentRecord. */
export const AGENT_FLAG = {
  alive: 1,
  sick: 2,
  resting: 4,
  child: 8,
  partner: 16,
  female: 32,
  diseased: 1024,
  /** state code is bits 6..9 */
  stateShift: 6,
  stateMask: 0b1111 << 6,
} as const;

/** Human label for an agent state code (mirrors observe.ts stateLabel). */
export function stateLabel(code: number): string {
  switch (code) {
    case 0: return "Dead";
    case 1: return "Wandering";
    case 2: return "Searching for food";
    case 3: return "Eating";
    case 4: return "Resting";
    case 5: return "Following parent";
    case 6: return "With family";
    case 7: return "Gathering";
    case 8: return "Travelling";
    case 9: return "Trading";
    default: return "Unknown";
  }
}
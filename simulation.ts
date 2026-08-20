/**
 * simulation.ts — The fundamental simulation loop.
 *
 * This file is the heart of the whole project and it must stay obvious:
 *
 *     WORLD
 *       |
 *       v
 *   agent perceives the world   (sees food within viewRadius)
 *       |
 *       v
 *   agent decides                (seek food / rest / wander)
 *       |
 *       v
 *   agent acts                   (moves, eats)
 *       |
 *       v
 *   agent's body rules run       (hunger, energy, sickness, aging, death)
 *       |
 *       v
 *   time advances                (1 tick = 1 hour)
 *       |
 *       v
 *   world changes                (food regrows at end of each day)
 *       |
 *       v
 *   repeat
 *
 * Simulation time is entirely independent from real time: calling tick()
 * 240 times simulates 10 days instantly. One seed drives every random
 * decision, so the whole thing is reproducible.
 */

import type { Config } from "./config.ts";
import { makeConfig, RUNTIME_CONFIG_KEYS } from "./config.ts";
import type { RNG } from "./rng.ts";
import { seededRng } from "./rng.ts";
import { World } from "./world.ts";
import { Agent } from "./agent.ts";
import * as rules from "./rules.ts";
import * as society from "./society.ts";
import { considerMigrations } from "./migration.ts";
import { updateSettlements } from "./settlements.ts";
import type { Settlement } from "./settlements.ts";
import type { ResourceType } from "./resource.ts";
import { RESOURCE_TYPES } from "./resource.ts";
import { inheritTraits } from "./traits.ts";
import { remember } from "./memory.ts";
import { setRelationship } from "./relationships.ts";
import { computeStats, formatDayRow } from "./stats.ts";
import type { DayRow } from "./stats.ts";
import { updateGroups } from "./groups.ts";
import type { Group } from "./groups.ts";
import { dailyDiplomacy } from "./diplomacy.ts";
import { updateTerritory } from "./territory.ts";
import { updateConflicts } from "./conflict.ts";
import type { Conflict } from "./conflict.ts";
import { knowledgeDailyPhase, checkKnowledgeAndTechLoss, livingKnowledgeCount, livingTechnologyCount } from "./knowledge.ts";
import { languageDailyPhase, yearlyLanguageDrift } from "./language.ts";
import type { Language } from "./language.ts";
import { updateWeather } from "./weather.ts";
import { initClimate, updateClimate } from "./climate.ts";
import { createDiseases, infectedCount } from "./disease.ts";
import type { DiseaseDef } from "./disease.ts";
import { updateDisasters } from "./disasters.ts";
import { updateDiseases } from "./disease.ts";
import { decayTrust } from "./trust.ts";
// ---- Phase 7-10 -------------------------------------------------------------
import { civilizationDailyPhase } from "./civilization.ts";
import type { Civilization } from "./civilization.ts";
import { polityDailyPhase } from "./political.ts";
import type { Polity } from "./political.ts";
import { warDailyPhase } from "./war.ts";
import type { War } from "./war.ts";
import { infrastructureDailyPhase, classifyCities } from "./infrastructure.ts";
import type { Infrastructure } from "./infrastructure.ts";
import { educationDailyPhase, lawDailyPhase, crimeDailyPhase } from "./education.ts";
import type { School } from "./education.ts";
import { cultureDailyPhase, beliefDailyPhase, updateClasses, inheritanceDailyPhase } from "./culture.ts";
import type { Culture, BeliefSystem, Dynasty } from "./culture.ts";
import { economyDailyPhase, moneyDailyPhase, bankingDailyPhase, taxationDailyPhase, publicSpendingPhase, industryDailyPhase } from "./economy.ts";
import type { Market, Currency, Loan } from "./economy.ts";
import { scienceDailyPhase } from "./science.ts";
import type { ScienceFinding } from "./science.ts";
import { historyDailyPhase } from "./history.ts";
import type { HistoryEntry, HistoricalFigure, WorldSnapshot } from "./history.ts";

/** The kinds of structured events the simulation emits for observers. */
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
  // ---- Phase 4: groups / governance / territory / conflict / diplomacy ----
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
  // ---- Phase 5: knowledge / language / economy -----------------------------
  | "knowledge_discovered"
  | "knowledge_taught"
  | "knowledge_lost"
  | "technology_developed"
  | "technology_lost"
  | "language_formed"
  | "language_diverged"
  // ---- Phase 6: weather / disease / disasters / climate --------------------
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
  // ---- Phase 7: civilizations / polities / war / infrastructure -------------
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
  // ---- Phase 8: culture / belief / education / law / crime / inheritance ----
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
  // ---- Phase 9: economy / science -------------------------------------------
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

/**
 * A structured event: a machine-readable record of something the world did.
 * The string log (`events`) is for humans on the CLI; this is the same
 * information in a shape the viewer can render without parsing text.
 */
export interface EventRecord {
  /** Monotonic sequence number used by observers as a read cursor. */
  id: number;
  tick: number;
  day: number;
  type: EventType;
  message: string;
  agentId?: number;
  agentId2?: number;
  /** Id of the event this one grew out of (disaster -> shortage -> outbreak). */
  relatedEventId?: number;
}

/** A living agent found outside the world (or holding a non-finite position). */
export interface WorldViolation {
  id: number;
  x: number;
  y: number;
  alive: boolean;
  reason: "out-of-bounds" | "not-finite";
}

export class Simulation {
  readonly config: Config;
  readonly rng: RNG;
  readonly world: World;
  readonly agents: Agent[];
  /** Secondary deterministic stream for Phase 7-10 daily phases, so they never
   *  perturb the Phase 1-6 randomness. Reset per day from (seed, day). */
  auxRng: RNG;
  /** id -> agent index, rebuilt each day for the Phase 7-10 phases. */
  agentIndex = new Map<number, Agent>();
  /** Total ticks elapsed. day = totalTicks / ticksPerDay. */
  totalTicks = 0;
  /** Rolling log of important events (capped to keep memory bounded). */
  events: string[] = [];
  /** One summary row per completed day. */
  dailyLog: DayRow[] = [];

  /** Structured events for observers, newest last (capped to bound memory). */
  eventRecords: EventRecord[] = [];

  /** Next id handed to a newborn (born people keep unique ids forever). */
  nextAgentId = 0;
  /** Cumulative births and deaths across the whole simulation. */
  totalBirths = 0;
  totalDeaths = 0;

  private eventSeq = 0;
  private eventRecordCap = 5000;

  private ticksInDay = 0;
  private birthsToday = 0;
  private deathsToday = 0;
  private mealsToday = 0;

  // ---- Phase 3: trade / migration / settlements ----------------------------
  /** Total trades completed across the whole run. */
  tradeCount = 0;
  /** Trades completed so far today (reset daily). */
  tradesToday = 0;
  /** Resource units exchanged in trades, by type. */
  resourcesTraded: Partial<Record<ResourceType, number>> = {};
  /** Unique agent pairs that have ever traded ("lowId|highId"). */
  tradingPairs = new Set<string>();
  /** Total migrations decided across the whole run. */
  migrationsTotal = 0;
  /** Migrations decided today (reset daily). */
  migrationsToday = 0;
  /** Settlements ever detected (active and dissolved). */
  settlements: Settlement[] = [];
  /** Consecutive qualifying days per region key (settlement detection). */
  settlementTrack = new Map<string, { days: number; population: number }>();
  /** Settlements that formed / dispersed over the whole run. */
  settlementFormations = 0;
  settlementDissolutions = 0;
  settlementSeq = 0;
  /** Resource nodes that have already logged a "depleted" event. */
  private depletedNodes = new Set<number>();

  // ---- Phase 4: groups / conflicts ------------------------------------------
  /** All groups ever detected (active and dissolved). */
  groups: Group[] = [];
  groupSeq = 0;
  /** Groups dissolved over the whole run. */
  groupDissolutions = 0;
  /** Groups that merged into another group over the whole run. */
  groupMerges = 0;
  /** All conflicts (active and resolved). */
  conflicts: Conflict[] = [];
  conflictSeq = 0;

  // ---- Phase 5: languages ------------------------------------------------------
  /** All languages that have ever existed. */
  languages: Language[] = [];
  languageSeq = 0;

  // ---- Phase 6: diseases / disasters -------------------------------------------
  /** The distinct diseases present in this world. */
  diseases: DiseaseDef[] = [];
  /** Distinct outbreaks detected over the whole run. */
  diseaseOutbreaks = 0;
  disasterSeq = 0;
  /** Disasters that started and ended over the whole run. */
  disasterEvents = 0;

  // ---- Phase 5-6: determinism-safe loss tracking --------------------------------
  /** Knowledge concepts whose loss has already been announced (per-run). */
  knowledgeLossLogged = new Set<string>();
  /** Technologies whose loss has already been announced (per-run). */
  techLossLogged = new Set<string>();
  /** Disease outbreaks already announced (per-run, "region|disease"). */
  flaggedOutbreaks = new Set<string>();

  // ---- Event causality ------------------------------------------------------------
  /** The most recent disaster event id (disaster -> food shortage -> outbreak). */
  activeDisasterEventId: number | null = null;
  /** The most recent food shortage event id, and the day it fired. */
  foodShortageEventId: number | null = null;
  foodShortageDay = -1;

  private lastYear = 0;

  // ---- Phase 7: civilizations / polities / war / infrastructure -----------------
  /** All civilizations ever recognised (active and collapsed). */
  civilizations: Civilization[] = [];
  civilizationSeq = 0;
  /** All political entities ever recognised. */
  polities: Polity[] = [];
  politySeq = 0;
  /** Consecutive qualifying days per group-cluster fingerprint (polity recognition). */
  polityTrack = new Map<string, number>();
  /** All wars ever fought. */
  wars: War[] = [];
  warSeq = 0;
  /** All infrastructure ever built. */
  infrastructure: Infrastructure[] = [];
  infrastructureSeq = 0;
  /** Schools founded by settlements/polities. */
  schools: School[] = [];
  schoolSeq = 0;
  /** Day per settlement id on which its classification was last logged. */
  cityLogDays = new Map<number, number>();

  // ---- Phase 8: culture / belief / dynasty ----------------------------------------
  /** All cultures ever recognised. */
  cultures: Culture[] = [];
  cultureSeq = 0;
  /** All belief systems ever formed. */
  beliefs: BeliefSystem[] = [];
  beliefSeq = 0;
  /** Dynasties (wealthy/illustrious lineages) that emerged. */
  dynasties: Dynasty[] = [];
  dynastySeq = 0;
  /** Agents whose inheritance has already been settled (to avoid double transfer). */
  inheritedAgents = new Set<number>();

  // ---- Phase 9: economy / science ---------------------------------------------------
  /** Per-region markets: supply, demand, price, volume. */
  markets = new Map<string, Market>();
  /** Cumulative trades per region key (drives currency emergence). */
  marketTrades = new Map<string, number>();
  /** All currencies ever minted. */
  currencies: Currency[] = [];
  currencySeq = 0;
  /** All outstanding loans. */
  loans: Loan[] = [];
  loanSeq = 0;
  /** Regional granaries fed by storage infrastructure, released in shortages. */
  granary = new Map<string, number>();
  /** All scientific findings ever made (global body of science). */
  scienceFindings: ScienceFinding[] = [];
  scienceSeq = 0;

  // ---- Phase 10: deep history --------------------------------------------------------
  /** Structured history entries (history-worthy events, uncapped-ish). */
  history: HistoryEntry[] = [];
  /** Historical figures: agents of lasting importance. */
  figures: HistoricalFigure[] = [];
  figureSeq = 0;
  /** Periodic snapshots of the whole world for time travel / comparison. */
  historySnapshots: WorldSnapshot[] = [];
  /** When the last snapshot was taken (day). */
  lastSnapshotDay = -1;

  constructor(config?: Config) {
    this.config = config ?? makeConfig();
    this.rng = seededRng(this.config.seed);
    this.auxRng = seededRng(this.config.seed + 7919);
    this.world = new World(this.config, this.rng);
    this.agents = [];
    for (let i = 0; i < this.config.population; i++) {
      const { x, y } = this.world.randomLandCell(this.rng);
      this.agents.push(new Agent(i, x, y, this.config, this.rng));
    }
    this.nextAgentId = this.agents.length;
    this.diseases = createDiseases(this.config.diseaseCount, this.rng);
    initClimate(this);
  }

  /** Current simulation day (0-based). */
  get day(): number {
    return Math.floor(this.totalTicks / this.config.ticksPerDay);
  }

  /** Current simulation year (0-based). */
  get year(): number {
    return Math.floor(this.day / this.config.daysPerYear);
  }

  /** Current hour within the day (0..ticksPerDay-1). */
  get hour(): number {
    return this.totalTicks % this.config.ticksPerDay;
  }

  /** Logs an event with the current day prefix, trimmed to the event cap. */
  log(message: string): void {
    this.events.push(`Day ${this.day}: ${message}`);
    if (this.events.length > this.config.eventLogLimit) {
      this.events.splice(0, this.events.length - this.config.eventLogLimit);
    }
  }

  /** Records a structured event for observers (also logged as text). */
  logEvent(
    type: EventType,
    message: string,
    agentId?: number,
    agentId2?: number,
    relatedEventId?: number,
  ): void {
    const record: EventRecord = {
      id: this.eventSeq++,
      tick: this.totalTicks,
      day: this.day,
      type,
      message,
      agentId,
      agentId2,
    };
    if (relatedEventId !== undefined) record.relatedEventId = relatedEventId;
    this.eventRecords.push(record);
    if (this.eventRecords.length > this.eventRecordCap) {
      this.eventRecords.splice(0, this.eventRecords.length - this.eventRecordCap);
    }
    // Keep the latest disaster event id so downstream consequences (food
    // shortages, outbreaks) can be chained back to their cause.
    if (type === "flood_started" || type === "drought_started" || type === "wildfire_started" || type === "storm_started" || type === "earthquake_started") {
      this.activeDisasterEventId = record.id;
    } else if (type === "disaster_ended") {
      this.activeDisasterEventId = null;
    }
    this.log(message);
  }

  /**
   * Removes a living agent from the world. Deaths inside groups and
   * conflicts go through here so counters, the event feed and family
   * notices all stay consistent.
   */
  killAgent(agent: Agent, cause: string): void {
    if (!agent.alive) return;
    agent.alive = false;
    agent.health = 0;
    this.totalDeaths++;
    this.deathsToday++;
    this.logEvent("death", `${agent.describe()} died (${cause})`, agent.id);
    this.notifyDeath(agent);
  }

  /**
   * Advances the simulation by one tick (one hour by default).
   * This IS the fundamental loop, expressed literally:
   *   perceive/decide/act -> body rules -> time -> (day end -> world change)
   */
  tick(): void {
    this.totalTicks++;
    this.ticksInDay++;

    for (const agent of this.agents) {
      if (!agent.alive) continue;
      const { ate, gathered, discovered } = agent.act(this.world, this.config, this.rng);
      if (ate) this.mealsToday++;
      void gathered;
      if (discovered) {
        this.logEvent(
          "resource_discovered",
          `${agent.describe()} discovered a ${discovered.type} patch`,
          agent.id,
        );
      }
      const wasSick = agent.sick;
      const weatherMult =
        this.config.weatherEnabled === 1
          ? this.world.weatherEnergyMultiplierAt(agent.x, agent.y, this.config.weatherRegionSize)
          : 1;
      const cause = rules.tick(agent, this.config, this.rng, weatherMult);
      if (!agent.sick && wasSick) {
        this.logEvent("recovered", `${agent.describe()} recovered from illness`, agent.id);
      } else if (agent.sick && !wasSick) {
        this.logEvent("sick", `${agent.describe()} became sick`, agent.id);
      }
      if (cause) {
        const label =
          cause === "disease" && agent.disease ? `disease (${agent.disease.def.name})` : cause;
        this.totalDeaths++;
        this.deathsToday++;
        this.logEvent("death", `${agent.describe()} died (${label})`, agent.id);
        this.notifyDeath(agent);
      }
    }

    if (this.ticksInDay >= this.config.ticksPerDay) {
      this.endDay();
    }
  }

  /** Advances a whole number of ticks (used by the pacing loop and "step"). */
  advance(ticks: number): void {
    for (let i = 0; i < ticks; i++) this.tick();
  }

  /**
   * Applies runtime-config changes to the running simulation. Only keys in
   * RUNTIME_CONFIG_KEYS are accepted — anything else requires a restart.
   * The engine, not the UI, decides what may change mid-run.
   */
  applyRuntimeConfig(overrides: Partial<Config>): { applied: string[]; rejected: string[] } {
    const applied: string[] = [];
    const rejected: string[] = [];
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) continue;
      if (!RUNTIME_CONFIG_KEYS.has(key as keyof Config)) {
        rejected.push(key);
        continue;
      }
      // The config object is a per-simulation copy, so mutating it here
      // never leaks into the base config used for restarts.
      (this.config as unknown as Record<string, unknown>)[key] = value;
      applied.push(key);
    }
    return { applied, rejected };
  }

  /**
   * Ends the current day. The order is fixed so the world is deterministic:
   *   social/trade -> groups -> diplomacy -> territory -> conflicts ->
   *   language -> knowledge -> weather -> disease -> disasters -> yearly
   *   drift -> world changes (regrowth uses today's weather/climate) ->
   *   migration -> trust decay -> settlement detection -> summary row.
   */
  private endDay(): void {
    this.ticksInDay = 0;
    const violations = this.validateWorldBounds();
    if (violations.length > 0) {
      console.warn(
        `WORLD BOUNDS VIOLATION: ${violations.length} living agent(s) outside the world`,
        violations.slice(0, 5),
      );
    }
    society.dailySocialPhase(this);
    society.dailyTrade(this);
    updateGroups(this);
    dailyDiplomacy(this);
    updateTerritory(this);
    updateConflicts(this);
    languageDailyPhase(this);
    knowledgeDailyPhase(this);
    updateWeather(this);
    updateDiseases(this);
    updateDisasters(this);

    if (this.year !== this.lastYear) {
      this.lastYear = this.year;
      updateClimate(this);
      yearlyLanguageDrift(this);
      checkKnowledgeAndTechLoss(this);
    }

    this.world.regrowFood(this.config, this.rng);
    this.world.regrowResources(this.config, this.rng);
    considerMigrations(this);
    for (const agent of this.agents) if (agent.alive) decayTrust(agent, this.config);
    this.logDailyGatherEvents();
    updateSettlements(this);
    this.detectFoodShortage();

    // ---- Phase 7-10 daily phases ---------------------------------------------
    // These run AFTER settlements are updated so they observe the final state
    // of the day. The order is fixed for determinism. They draw from auxRng,
    // a per-day secondary stream, so they never disturb Phase 1-6 behaviour.
    this.auxRng = seededRng(this.config.seed * 37 + this.day * 7919);
    this.agentIndex = new Map(this.agents.map((a) => [a.id, a]));
    cultureDailyPhase(this);
    beliefDailyPhase(this);
    educationDailyPhase(this);
    lawDailyPhase(this);
    crimeDailyPhase(this);
    updateClasses(this);
    inheritanceDailyPhase(this);
    polityDailyPhase(this);
    civilizationDailyPhase(this);
    warDailyPhase(this);
    infrastructureDailyPhase(this);
    economyDailyPhase(this);
    moneyDailyPhase(this);
    bankingDailyPhase(this);
    taxationDailyPhase(this);
    publicSpendingPhase(this);
    industryDailyPhase(this);
    scienceDailyPhase(this);
    classifyCities(this);
    historyDailyPhase(this);

    const row = computeStats(
      this.world,
      this.agents,
      this.day,
      this.year,
      this.birthsToday,
      this.deathsToday,
      this.mealsToday,
      this.config,
      {
        wood: this.world.totalResource("wood"),
        stone: this.world.totalResource("stone"),
        tradesToday: this.tradesToday,
        migrationsToday: this.migrationsToday,
        settlements: this.activeSettlements(),
      },
      {
        groups: this.groups.filter((g) => g.dissolvedDay === null).length,
        conflictCount: this.conflicts.filter((c) => c.stage !== "resolved").length,
        languages: this.languages.length,
        knowledge: livingKnowledgeCount(this),
        technologies: livingTechnologyCount(this),
        infected: infectedCount(this),
        disasters: this.world.activeDisasters.filter((d) => d.endedDay === null).length,
        civilizations: this.civilizations.length,
        polities: this.polities.length,
        wars: this.wars.length,
        cultures: this.cultures.length,
        beliefs: this.beliefs.length,
        currencies: this.currencies.length,
        schools: this.schools.length,
        scienceFindings: this.scienceFindings.length,
        dynasties: this.dynasties.length,
        figures: this.figures.length,
      },
    );
    this.dailyLog.push(row);
    this.birthsToday = 0;
    this.deathsToday = 0;
    this.mealsToday = 0;
    this.tradesToday = 0;
    this.migrationsToday = 0;
    for (const agent of this.agents) {
      agent.gatheredToday = {};
      agent.dailyPractice = {};
    }
  }

  /** A sharp drop in food, or deep scarcity, is an event with a cause. */
  private detectFoodShortage(): void {
    const food = this.world.totalFood();
    const prev = this.dailyLog.length > 0 ? this.dailyLog[this.dailyLog.length - 1]!.availableFood : food;
    const collapsed = prev > 0 && food < prev * 0.75;
    const starving = this.agents.filter((a) => a.alive && a.hunger >= this.config.hungerSevere).length;
    if (!collapsed && starving < 3) return;
    this.foodShortageEventId = this.eventSeq;
    this.foodShortageDay = this.day;
    this.logEvent(
      "food_shortage",
      collapsed
        ? `Food collapsed in this world (${Math.round(prev)} -> ${Math.round(food)})`
        : `${starving} people are starving`,
      undefined,
      undefined,
      this.activeDisasterEventId ?? undefined,
    );
  }

  /** Recent cause of scarcity, used to chain outbreak events to their cause. */
  causeOfShortage(): number | undefined {
    if (this.day - this.foodShortageDay <= 60 && this.foodShortageEventId !== null) {
      return this.foodShortageEventId;
    }
    return this.activeDisasterEventId ?? undefined;
  }

  /** Aggregated, bounded daily "gathered" events + node-depletion notices. */
  private logDailyGatherEvents(): void {
    for (const agent of this.agents) {
      if (!agent.alive) continue;
      for (const type of RESOURCE_TYPES) {
        const amount = agent.gatheredToday[type] ?? 0;
        if (amount >= 1) {
          this.logEvent(
            "resource_gathered",
            `${agent.describe()} gathered ${Math.round(amount)} ${type} today`,
            agent.id,
          );
        }
      }
    }
    for (const node of this.world.resources) {
      if (node.quantity <= 0 && !this.depletedNodes.has(node.id)) {
        this.depletedNodes.add(node.id);
        this.logEvent("resource_depleted", `A ${node.type} deposit near (${node.x},${node.y}) ran out`, undefined, node.id);
      }
    }
  }

  /** The number of currently active (not dissolved) settlements. */
  activeSettlements(): number {
    let count = 0;
    for (const s of this.settlements) if (s.dissolvedDay === null) count++;
    return count;
  }

  /**
   * A successful reproduction creates a child: a unique id, age 0, inherited
   * traits, and the full web of family references and relationships.
   */
  createChild(mother: Agent, father: Agent): Agent {
    const config = this.config;
    const traits = inheritTraits(mother.traits, father.traits, config, this.rng);
    const child = Agent.newborn(
      this.nextAgentId++,
      mother.x,
      mother.y,
      config,
      this.rng,
      Math.max(mother.generation, father.generation) + 1,
      traits,
    );
    this.agents.push(child);
    child.birthDay = this.day;

    // Parent/child references, both directions.
    child.parents.push(mother, father);
    mother.children.push(child);
    father.children.push(child);

    // Sibling relationships with every existing child of either parent.
    const siblings = new Set<Agent>([...mother.children, ...father.children]);
    for (const sibling of siblings) {
      if (sibling === child) continue;
      setRelationship(child, sibling.id, "sibling", 70);
      setRelationship(sibling, child.id, "sibling", 70);
    }

    // Parent/child relationships, both directions.
    setRelationship(child, mother.id, "child", 90);
    setRelationship(child, father.id, "child", 90);
    setRelationship(mother, child.id, "parent", 90);
    setRelationship(father, child.id, "parent", 90);

    // Memories for all three people.
    remember(mother, { type: "child_birth", importance: 90, relatedAgentId: child.id, description: `${child.describe()} was born` }, this.day, config);
    remember(father, { type: "child_birth", importance: 90, relatedAgentId: child.id, description: `${child.describe()} was born` }, this.day, config);
    remember(child, { type: "birth", importance: 5, relatedAgentId: null, description: "I was born" }, this.day, config);

    this.birthsToday++;
    this.totalBirths++;
    this.logEvent("birth", `${child.describe()} born to ${mother.describe()} and ${father.describe()}`, child.id);
    return child;
  }

  /**
   * When someone dies, their living family (parents, children, partner)
   * is told with a high-importance memory. The dead person is never
   * deleted — they remain as historical data for ancestry.
   */
  notifyDeath(dead: Agent): void {
    const family: Agent[] = [...dead.parents, ...dead.children];
    if (dead.partner) family.push(dead.partner);
    for (const relative of family) {
      if (!relative.alive) continue;
      remember(
        relative,
        { type: "death", importance: 80, relatedAgentId: dead.id, description: `${dead.describe()} died` },
        this.day,
        this.config,
      );
    }
  }

  /**
   * Convenience: run a whole number of days in one call.
   * `run(365)` simulates a full year instantly.
   */
  run(days: number): void {
    for (let d = 0; d < days; d++) {
      for (let t = 0; t < this.config.ticksPerDay; t++) this.tick();
    }
  }

  /** Compact one-line summary of the most recent day (or an empty note). */
  latestSummary(): string {
    const last = this.dailyLog[this.dailyLog.length - 1];
    return last ? formatDayRow(last) : "(no days completed yet)";
  }

  /**
   * Dev-time invariant check: no living agent may ever leave the world or
   * hold a non-finite coordinate. Returns every violation; callers (tests,
   * endDay) use this to prove world-boundary correctness.
   */
  validateWorldBounds(): WorldViolation[] {
    const violations: WorldViolation[] = [];
    for (const agent of this.agents) {
      if (!agent.alive) continue;
      if (!Number.isFinite(agent.x) || !Number.isFinite(agent.y)) {
        violations.push({
          id: agent.id,
          x: agent.x,
          y: agent.y,
          alive: true,
          reason: "not-finite",
        });
      } else if (!this.world.inBounds(agent.x, agent.y)) {
        violations.push({
          id: agent.id,
          x: agent.x,
          y: agent.y,
          alive: true,
          reason: "out-of-bounds",
        });
      }
    }
    return violations;
  }
}

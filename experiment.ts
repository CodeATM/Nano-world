/**
 * experiment.ts — The Experiment Lab model.
 *
 * An experiment is a named simulation with a base (immutable) config, a
 * runtime speed, an optional "run until" condition, and a view onto the
 * live simulation state. The server owns pacing; this module owns the
 * lifecycle and the buffering of state for viewers.
 *
 *   restart  -> a fresh Simulation is built from a COPY of the base config,
 *               so live runtime overrides never contaminate future restarts.
 */

import { Simulation } from "./simulation.ts";
import type { EventRecord } from "./simulation.ts";
import { DEFAULT_CONFIG, makeConfig, type Config } from "./config.ts";
import {
  buildSnapshot,
  metrics,
  agentDetail,
  experimentResult,
  timelineSeries,
  liveStats,
} from "./observe.ts";
import type { Snapshot, AgentDetail, Metrics, ExperimentResult, SeriesPoint } from "./observe.ts";
import { evaluateConditions, isEmpty } from "./conditions.ts";
import type { RunConditionSpec } from "./conditions.ts";
import { normalizeConfig, validateConfig, validateRuntimeOverrides } from "./validation.ts";
import type { ValidationError } from "./validation.ts";
import { eventChain, worldAnalytics, compareWorlds, archiveWorld } from "./history.ts";

export type ExperimentStatus = "running" | "paused" | "completed" | "stopped" | "failed";

export interface FoodChangeEntry {
  seq: number;
  changes: [number, number, number][];
}

export interface ResourceChangeEntry {
  seq: number;
  changes: [number, string, number][];
}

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

export interface ApplyResult {
  applied: string[];
  rejected: string[];
  errors: ValidationError[];
}

const SNAPSHOT_RING = 64;
const FOOD_LOG_RING = 256;

export class Experiment {
  readonly id: string;
  name: string;
  /** The base config. Never mutated after creation — copies feed simulations. */
  readonly config: Config;
  status: ExperimentStatus = "paused";
  speed = 10;
  runUntil: RunConditionSpec | null = null;
  readonly createdAt = Date.now();
  completedAt: number | null = null;
  conditionTriggered = false;
  failure: string | null = null;

  sim: Simulation;

  private latestSnapshot: Snapshot | null = null;
  private snapshotRing: Snapshot[] = [];
  private foodSeq = 0;
  private foodLog: FoodChangeEntry[] = [];
  private resourceSeq = 0;
  private resourceLog: ResourceChangeEntry[] = [];

  constructor(id: string, name: string, config: Config) {
    this.id = id;
    this.name = name;
    this.config = config;
    this.sim = new Simulation({ ...config });
    this.recordSnapshot();
  }

  // ---- lifecycle ----------------------------------------------------------

  start(): void {
    if (this.status === "completed" || this.status === "failed") return;
    this.status = "running";
  }

  pause(): void {
    if (this.status === "running") this.status = "paused";
  }

  stop(): void {
    this.status = "stopped";
    this.completedAt = Date.now();
  }

  fail(message: string): void {
    this.status = "failed";
    this.failure = message;
    this.completedAt = Date.now();
  }

  /** Rebuilds the world from the base config. Always lands paused. */
  restart(): void {
    this.sim = new Simulation({ ...this.config });
    this.latestSnapshot = null;
    this.snapshotRing = [];
    this.foodSeq = 0;
    this.foodLog = [];
    this.resourceSeq = 0;
    this.resourceLog = [];
    this.conditionTriggered = false;
    this.completedAt = null;
    this.failure = null;
    this.status = "paused";
    this.recordSnapshot();
  }

  setSpeed(ticks: number): void {
    this.speed = Math.max(1, Math.min(240, Math.round(ticks) || 10));
  }

  setRunUntil(spec: RunConditionSpec | null): void {
    this.runUntil = spec && spec.conditions.length > 0 ? spec : null;
  }

  // ---- advancing ----------------------------------------------------------

  /** Advances while paused (step button) — allowed in any non-terminal state. */
  step(ticks: number): void {
    if (this.status === "completed" || this.status === "failed") return;
    this.sim.advance(Math.max(1, Math.round(ticks)));
    this.recordSnapshot();
    this.afterAdvance();
  }

  /** Advances while running (called by the server pacing loop). */
  advance(ticks: number): void {
    if (this.status !== "running") return;
    this.sim.advance(Math.max(1, Math.round(ticks)));
    this.recordSnapshot();
    this.afterAdvance();
  }

  private afterAdvance(): void {
    const m = metrics(this.sim);
    if (m.population <= 0) {
      this.status = "completed";
      this.completedAt = Date.now();
      return;
    }
    if (!isEmpty(this.runUntil) && evaluateConditions(this.runUntil, m)) {
      this.conditionTriggered = true;
      this.completedAt = Date.now();
      this.status = "paused";
    }
  }

  private recordSnapshot(): void {
    const snap = buildSnapshot(this.sim);
    this.latestSnapshot = snap;
    this.snapshotRing.push(snap);
    if (this.snapshotRing.length > SNAPSHOT_RING) this.snapshotRing.shift();
    if (snap.foodChanges.length > 0) {
      this.foodLog.push({ seq: ++this.foodSeq, changes: snap.foodChanges });
      if (this.foodLog.length > FOOD_LOG_RING) this.foodLog.shift();
    }
    if (snap.resourceChanges.length > 0) {
      this.resourceLog.push({ seq: ++this.resourceSeq, changes: snap.resourceChanges });
      if (this.resourceLog.length > FOOD_LOG_RING) this.resourceLog.shift();
    }
  }

  // ---- runtime overrides ---------------------------------------------------

  applyOverrides(raw: Record<string, unknown>): ApplyResult {
    const validation = validateRuntimeOverrides(raw);
    const invalid = new Set(validation.errors.map((e) => e.key));
    const valid: Record<string, unknown> = {};
    const rejected: string[] = [];
    for (const [key, value] of Object.entries(raw)) {
      if (invalid.has(key)) rejected.push(key);
      else valid[key] = value;
    }
    const { applied } = this.sim.applyRuntimeConfig(valid as Partial<Config>);
    return { applied, rejected, errors: validation.errors };
  }

  // ---- observation reads ----------------------------------------------------

  get latest(): Snapshot | null {
    return this.latestSnapshot;
  }

  eventsSince(afterId: number): EventRecord[] {
    const from = Number.isFinite(afterId) && afterId >= 0 ? Math.floor(afterId) : -1;
    return this.sim.eventRecords.filter((e) => e.id > from);
  }

  foodSince(seq: number): { entries: FoodChangeEntry[]; foodSeq: number } {
    const from = Number.isFinite(seq) && seq >= 0 ? Math.floor(seq) : 0;
    return { entries: this.foodLog.filter((e) => e.seq > from), foodSeq: this.foodSeq };
  }

  resourceSince(seq: number): { entries: ResourceChangeEntry[]; resourceSeq: number } {
    const from = Number.isFinite(seq) && seq >= 0 ? Math.floor(seq) : 0;
    return { entries: this.resourceLog.filter((e) => e.seq > from), resourceSeq: this.resourceSeq };
  }

  agentDetail(id: number): AgentDetail | null {
    return agentDetail(this.sim, id);
  }

  /**
   * Static world layout for rendering: water + food grids (row-major) plus
   * the material resource nodes (positions never change).
   */
  terrain(): {
    width: number;
    height: number;
    water: number[];
    food: number[];
    resources: { id: number; type: string; x: number; y: number; quantity: number }[];
  } {
    const { width, height, water, food } = this.sim.world;
    const flatWater = new Array<number>(width * height);
    const flatFood = new Array<number>(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        flatWater[i] = water[y]![x]! ? 1 : 0;
        flatFood[i] = food[y]![x]!;
      }
    }
    return {
      width,
      height,
      water: flatWater,
      food: flatFood,
      resources: this.sim.world.resources.map((n) => ({
        id: n.id,
        type: n.type,
        x: n.x,
        y: n.y,
        quantity: Math.round(n.quantity),
      })),
    };
  }

  metrics(): Metrics {
    return metrics(this.sim);
  }

  liveStats() {
    return liveStats(this.sim);
  }

  results(): ExperimentResult {
    return experimentResult(this.sim, this.config.population);
  }

  timeline(maxPoints = 160): SeriesPoint[] {
    return timelineSeries(this.sim, maxPoints);
  }

  // ---- Phase 7-10 reads -------------------------------------------------------

  civilizations() {
    return this.sim.civilizations.map((c) => ({
      id: c.id,
      name: c.name,
      foundingDay: c.foundingDay,
      collapseDay: c.collapseDay,
      population: c.population,
      peakPopulation: c.peakPopulation,
      center: { x: Math.round(c.center.x), y: Math.round(c.center.y) },
      cultureIds: [...c.cultureIds],
      languageIds: [...c.languageIds],
      groupIds: [...c.groupIds],
      settlementIds: [...c.settlementIds],
      polityIds: [...c.polityIds],
      history: c.history,
    }));
  }

  polities() {
    return this.sim.polities.map((p) => ({
      id: p.id,
      name: p.name,
      type: p.type,
      foundingDay: p.foundingDay,
      collapseDay: p.collapseDay,
      population: p.population,
      peakPopulation: p.peakPopulation,
      center: { x: Math.round(p.center.x), y: Math.round(p.center.y) },
      leaderId: p.leaderId,
      cohesion: Math.round(p.cohesion),
      administration: p.administration,
      civilizationId: p.civilizationId,
      treasury: { ...p.treasury, money: p.treasuryMoney },
      laws: p.laws,
      groupIds: [...p.groupIds],
      settlementIds: [...p.settlementIds],
    }));
  }

  wars() {
    return this.sim.wars.map((w) => ({
      id: w.id,
      name: w.name,
      cause: w.cause,
      sideA: w.sideA,
      sideB: w.sideB,
      startDay: w.startDay,
      endDay: w.endDay,
      casualties: w.casualties,
      resourcesConsumed: Math.round(w.resourcesConsumed),
      territorialChange: w.territorialChange,
      outcome: w.outcome,
      winner: w.winner,
      location: { x: Math.round(w.location.x), y: Math.round(w.location.y) },
    }));
  }

  cultures() {
    return this.sim.cultures.map((c) => ({
      id: c.id,
      name: c.name,
      foundingDay: c.foundingDay,
      ancestorCultureId: c.ancestorCultureId,
      members: c.agentIds.size,
      values: c.values,
    }));
  }

  beliefs() {
    return this.sim.beliefs.map((b) => ({
      id: b.id,
      name: b.name,
      cultureId: b.cultureId,
      foundingDay: b.foundingDay,
      tenets: b.tenets,
      followers: b.followerIds.size,
      institutionCostPerDay: b.institutionCostPerDay,
    }));
  }

  currencies() {
    return this.sim.currencies.map((c) => ({
      id: c.id,
      name: c.name,
      issuer: c.issuer,
      mintedDay: c.mintedDay,
      supply: c.supply,
      value: c.value,
      stability: Math.round(c.stability),
      regionKeys: [...c.regionKeys],
    }));
  }

  schools() {
    return this.sim.schools.map((s) => ({
      id: s.id,
      x: Math.round(s.x),
      y: Math.round(s.y),
      ownerType: s.ownerType,
      ownerId: s.ownerId,
      foundedDay: s.foundedDay,
      dissolvedDay: s.dissolvedDay,
    }));
  }

  dynasties() {
    return this.sim.dynasties.map((d) => ({
      id: d.id,
      name: d.name,
      founderId: d.founderId,
      foundingDay: d.foundingDay,
      generations: d.generations,
      members: d.memberIds.size,
      totalWealth: Math.round(d.totalWealth),
    }));
  }

  figures() {
    return this.sim.figures.map((f) => ({ ...f }));
  }

  historyTimeline() {
    return this.sim.history.map((h) => ({ ...h }));
  }

  snapshots() {
    return this.sim.historySnapshots.map((s) => ({ ...s }));
  }

  analytics() {
    return worldAnalytics(this.sim);
  }

  archive() {
    return archiveWorld(this.sim);
  }

  eventChain(eventId: number) {
    return eventChain(this.sim, eventId);
  }

  compareWith(other: Experiment) {
    return compareWorlds(this.sim, other.sim);
  }

  info(): ExperimentInfo {
    return {
      id: this.id,
      name: this.name,
      status: this.status,
      tick: this.sim.totalTicks,
      day: this.sim.day,
      year: this.sim.year,
      hour: this.sim.hour,
      speed: this.speed,
      initialPopulation: this.config.population,
      createdAt: this.createdAt,
      completedAt: this.completedAt,
      conditionTriggered: this.conditionTriggered,
      failure: this.failure,
    };
  }
}

/** In-memory registry of experiments (one per browser session). */
export class ExperimentRegistry {
  private byId = new Map<string, Experiment>();
  private idSeq = 0;

  create(name: string | undefined, rawConfig: unknown): { experiment: Experiment; errors: ValidationError[] } {
    const clean = normalizeConfig(rawConfig);
    // The default starting food was tuned for the default population (100).
    // When the caller leaves it at the default value, scale it up with the
    // population so a large world gets the classic ~4 food per starter
    // instead of starving on day one. Deliberately low food (e.g. the Harsh
    // preset) is respected.
    if (clean.initialFood === DEFAULT_CONFIG.initialFood) {
      clean.initialFood = Math.max(DEFAULT_CONFIG.initialFood, Math.round((clean.population as number) * 4));
    }
    const validation = validateConfig(clean);
    if (!validation.ok) {
      throw new Error(validation.errors.map((e) => e.message).join(" "));
    }
    const id = `exp-${Date.now().toString(36)}-${(this.idSeq++).toString(36)}`;
    const exp = new Experiment(id, (name || "Experiment").trim(), makeConfig(clean as Partial<Config>));
    this.byId.set(id, exp);
    return { experiment: exp, errors: validation.errors };
  }

  get(id: string): Experiment | undefined {
    return this.byId.get(id);
  }

  remove(id: string): boolean {
    return this.byId.delete(id);
  }

  list(): Experiment[] {
    return [...this.byId.values()];
  }

  clear(): void {
    this.byId.clear();
  }
}

/** A fresh random seed in [0, 2^32). */
export function randomSeed(): number {
  return Math.floor(Math.random() * 0x100000000);
}
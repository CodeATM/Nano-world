/**
 * infrastructure.ts — Phase 7: Infrastructure and city classification.
 *
 * Infrastructure is built by settlements and polities that have the means and
 * the knowledge — and every kind has a REAL effect on the world:
 *   road      -> the cell (and neighbours) cost less energy to travel
 *   bridge    -> a water cell becomes walkable
 *   well      -> nearby people recover health
 *   storage   -> feeds a regional granary released during shortages
 *   irrigation-> the cell regrows food faster
 *
 * Cities are a *derived classification* of settlements from their real,
 * observed population — the engine never scripted "make a city".
 */

import type { Simulation } from "./simulation.ts";
import type { Settlement } from "./settlements.ts";
import type { Polity } from "./political.ts";
import { regionKeyOf } from "./regions.ts";
import { recordHistory } from "./history.ts";

export type InfrastructureType = "road" | "storage" | "well" | "bridge" | "irrigation";

export interface Infrastructure {
  id: number;
  type: InfrastructureType;
  x: number;
  y: number;
  ownerType: "settlement" | "polity";
  ownerId: number;
  builtDay: number;
  dissolvedDay: number | null;
}

const INFRA_RADIUS = 2;
const WELL_HEAL = 0.3;
const GRANARY_CAPACITY_PER_STORAGE = 20;
const GRANARY_FILL_PER_STORAGE = 10;

export function infrastructureDailyPhase(sim: Simulation): void {
  if (sim.config.infrastructureEnabled !== 1) return;
  buildInfrastructure(sim);
  applyWellEffects(sim);
  applyGranary(sim);
  pruneDissolved(sim);
}

function canBuild(sim: Simulation, x: number, y: number): boolean {
  if (sim.config.knowledgeEnabled !== 1) return false;
  const size = sim.config.weatherRegionSize;
  const radius = sim.config.weatherRegionSize;
  for (const a of sim.agents) {
    if (!a.alive) continue;
    if (Math.hypot(a.x - x, a.y - y) > radius) continue;
    if (a.technologies.has("construction")) return true;
    if (a.knowledge.has("construction")) return true;
  }
  void size;
  return false;
}

function buildInfrastructure(sim: Simulation): void {
  const chance = sim.config.infrastructureBuildChancePerDay;
  const active = sim.infrastructure.filter((i) => i.dissolvedDay === null).length;
  if (active >= 150) return;
  const owners: { type: "settlement" | "polity"; id: number; x: number; y: number }[] = [];
  for (const s of sim.settlements) {
    if (s.dissolvedDay !== null) continue;
    if (s.population < 5) continue;
    owners.push({ type: "settlement", id: s.id, x: s.x, y: s.y });
  }
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    owners.push({ type: "polity", id: p.id, x: p.center.x, y: p.center.y });
  }
  for (const owner of owners) {
    if (!canBuild(sim, owner.x, owner.y)) continue;
    if (sim.auxRng() >= chance) continue;
    const type = chooseType(sim, owner);
    if (type === null) continue;
    const id = ++sim.infrastructureSeq;
    const inf: Infrastructure = {
      id,
      type,
      x: owner.x,
      y: owner.y,
      ownerType: owner.type,
      ownerId: owner.id,
      builtDay: sim.day,
      dissolvedDay: null,
    };
    sim.infrastructure.push(inf);
    applyBuild(sim, inf);
    sim.logEvent("infrastructure_built", `A ${type} was built at (${Math.round(owner.x)},${Math.round(owner.y)})`);
    recordHistory(sim, "infrastructure", id, `A ${type} was built`);
  }
}

function chooseType(sim: Simulation, owner: { x: number; y: number }): InfrastructureType | null {
  const world = sim.world;
  const types: InfrastructureType[] = [];
  // Roads and irrigation need open land; bridges need water nearby.
  if (world.inBounds(owner.x, owner.y) && world.walkable(owner.x, owner.y)) {
    if (!world.roadCells.has(`${owner.x},${owner.y}`)) types.push("road");
    if (!world.irrigationCells.has(`${owner.x},${owner.y}`)) types.push("irrigation");
  }
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      const x = owner.x + dx;
      const y = owner.y + dy;
      if (world.inBounds(x, y) && world.water[y][x] && !world.bridgeCells.has(`${x},${y}`)) {
        types.push("bridge");
        break;
      }
    }
    if (types.includes("bridge")) break;
  }
  types.push("storage", "well");
  const weights = sim.config.moneyEnabled === 1 ? [3, 2, 1, 1, 2] : [3, 2, 1, 1, 2];
  const total = weights.reduce((a, b) => a + b, 0);
  let roll = sim.auxRng() * total;
  for (let i = 0; i < types.length; i++) {
    roll -= weights[i % weights.length];
    if (roll <= 0) return types[i];
  }
  return types[0];
}

function applyBuild(sim: Simulation, inf: Infrastructure): void {
  const world = sim.world;
  const cell = `${inf.x},${inf.y}`;
  switch (inf.type) {
    case "road":
      for (let dx = -INFRA_RADIUS; dx <= INFRA_RADIUS; dx++) {
        for (let dy = -INFRA_RADIUS; dy <= INFRA_RADIUS; dy++) {
          const x = inf.x + dx;
          const y = inf.y + dy;
          if (world.inBounds(x, y) && !world.water[y][x]) world.roadCells.add(`${x},${y}`);
        }
      }
      break;
    case "irrigation":
      for (let dx = -INFRA_RADIUS; dx <= INFRA_RADIUS; dx++) {
        for (let dy = -INFRA_RADIUS; dy <= INFRA_RADIUS; dy++) {
          const x = inf.x + dx;
          const y = inf.y + dy;
          if (world.inBounds(x, y) && !world.water[y][x]) world.irrigationCells.add(`${x},${y}`);
        }
      }
      break;
    case "bridge":
      for (let dx = -2; dx <= 2; dx++) {
        for (let dy = -2; dy <= 2; dy++) {
          const x = inf.x + dx;
          const y = inf.y + dy;
          if (world.inBounds(x, y) && world.water[y][x]) {
            world.bridgeCells.add(`${x},${y}`);
            return;
          }
        }
      }
      break;
    default:
      break;
  }
}

function applyWellEffects(sim: Simulation): void {
  for (const inf of sim.infrastructure) {
    if (inf.type !== "well" || inf.dissolvedDay !== null) continue;
    for (const a of sim.agents) {
      if (!a.alive || a.health >= 100) continue;
      if (Math.hypot(a.x - inf.x, a.y - inf.y) > 8) continue;
      a.health = Math.min(100, a.health + WELL_HEAL);
    }
  }
}

function applyGranary(sim: Simulation): void {
  const size = sim.config.settlementRegionSize;
  const byRegion = new Map<string, { storage: number; settlement?: Settlement }>();
  for (const inf of sim.infrastructure) {
    if (inf.type !== "storage" || inf.dissolvedDay !== null) continue;
    const key = regionKeyOf(inf.x, inf.y, size);
    const entry = byRegion.get(key) ?? { storage: 0 };
    entry.storage++;
    byRegion.set(key, entry);
  }
  for (const s of sim.settlements) {
    if (s.dissolvedDay !== null) continue;
    const entry = byRegion.get(s.regionKey);
    if (entry) entry.settlement = s;
  }
  for (const [key, entry] of byRegion) {
    if (entry.storage === 0) continue;
    const cap = entry.storage * GRANARY_CAPACITY_PER_STORAGE;
    const current = sim.granary.get(key) ?? 0;
    sim.granary.set(key, Math.min(cap, current + entry.storage * GRANARY_FILL_PER_STORAGE));
    // Release food to the hungriest people in the region.
    const hungry = sim.agents
      .filter((a) => a.alive && a.hunger >= sim.config.hungerSevere && regionKeyOf(a.x, a.y, size) === key)
      .sort((a, b) => b.hunger - a.hunger);
    for (const a of hungry) {
      const available = sim.granary.get(key) ?? 0;
      if (available <= 0) break;
      const need = Math.min(10, a.hunger * 0.5);
      a.hunger = Math.max(0, a.hunger - need);
      sim.granary.set(key, available - need);
    }
  }
}

function pruneDissolved(sim: Simulation): void {
  for (const inf of sim.infrastructure) {
    if (inf.dissolvedDay !== null) continue;
    const ownerGone =
      inf.ownerType === "settlement"
        ? !sim.settlements.some((s) => s.id === inf.ownerId && s.dissolvedDay === null)
        : !sim.polities.some((p) => p.id === inf.ownerId && p.collapseDay === null);
    if (ownerGone) inf.dissolvedDay = sim.day;
  }
}

/** Derived city classification for every settlement, from real population. */
export function classifyCities(sim: Simulation): void {
  if (sim.config.cityEnabled !== 1) return;
  for (const s of sim.settlements) {
    if (s.dissolvedDay !== null) continue;
    const label: Settlement["classification"] =
      s.population >= 100
        ? "major city"
        : s.population >= 50
          ? "city"
          : s.population >= 25
            ? "town"
            : s.population >= 10
              ? "village"
              : "hamlet";
    if (label !== s.classification) {
      const lastLog = sim.cityLogDays.get(s.id) ?? -Infinity;
      if (sim.day - lastLog >= 30) {
        sim.cityLogDays.set(s.id, sim.day);
        sim.logEvent("city_classified", `A settlement became a ${label} (population ${s.population})`);
        recordHistory(sim, "city", s.id, `A settlement became a ${label} (population ${s.population})`);
      }
      s.classification = label;
    }
  }
}


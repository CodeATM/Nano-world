/**
 * disasters.ts — Localised natural disasters (Phase 6).
 *
 * Disasters are regional and temporary. A flood destroys the food of one
 * area, a drought starves one region's growth for a season, a wildfire
 * burns through wood and spreads to its neighbours, a storm tears through
 * a settlement, an earthquake shatters stone. They are localised — the
 * whole world is never destroyed at once — and each one is a seed for the
 * cascading consequences the other systems then carry forward.
 */

import type { Simulation } from "./simulation.ts";
import type { EventType } from "./simulation.ts";
import { chance } from "./rng.ts";
import { regionKeyOf, regionCenter } from "./regions.ts";
import type { RNG } from "./rng.ts";
import { regionKeyToInts } from "./disaster-util.ts";

export type DisasterType = "flood" | "drought" | "wildfire" | "storm" | "earthquake";

export interface Disaster {
  id: number;
  type: DisasterType;
  regionKey: string;
  x: number;
  y: number;
  startDay: number;
  duration: number;
  intensity: number;
  endedDay: number | null;
}

/** A flood/bushfire/earthquake hits people's bodies as well as the land. */
const HEALTH_DAMAGE: Record<DisasterType, number> = {
  flood: 5,
  drought: 0,
  wildfire: 6,
  storm: 3,
  earthquake: 8,
};

/** How many days each disaster lingers (droughts are slow, quakes instant). */
const BASE_DURATION: Record<DisasterType, number> = {
  flood: 5,
  drought: 60,
  wildfire: 9,
  storm: 3,
  earthquake: 1,
};

/** The daily disaster phase: spawn new ones, apply effects, end old ones. */
export function updateDisasters(sim: Simulation): void {
  const { config } = sim;
  if (config.disasterEnabled !== 1) return;

  spawnDisasters(sim);
  for (const disaster of [...sim.world.activeDisasters]) {
    applyDisasterEffect(sim, disaster);
    if (sim.day >= disaster.startDay + disaster.duration) {
      endDisaster(sim, disaster);
    }
  }
}

/** Rolls disaster chances per region, weighted by climate and season. */
function spawnDisasters(sim: Simulation): void {
  const { config, world } = sim;
  const size = config.weatherRegionSize;
  const cols = Math.ceil(config.width / size);
  const rows = Math.ceil(config.height / size);

  for (let ry = 0; ry < rows; ry++) {
    for (let rx = 0; rx < cols; rx++) {
      const key = `${rx},${ry}`;
      if (world.activeDisasters.some((d) => d.regionKey === key && d.endedDay === null)) continue;
      const climate = world.climate.get(key);
      if (!climate) continue;
      if (!chance(sim.rng, config.disasterChancePerDay)) continue;
      const type = pickDisasterType(sim, climate);
      if (!type) continue;
      const center = regionCenter(key, size);
      const disaster: Disaster = {
        id: ++sim.disasterSeq,
        type,
        regionKey: key,
        x: center.x,
        y: center.y,
        startDay: sim.day,
        duration: BASE_DURATION[type] + (type === "drought" ? Math.round(sim.rng() * 40) : 0),
        intensity: 0.4 + sim.rng() * 0.6,
        endedDay: null,
      };
      world.activeDisasters.push(disaster);
      sim.logEvent(`${type}_started` as EventType, `A ${type} hit region ${key}`, undefined, disaster.id);
    }
  }
}

function pickDisasterType(
  sim: Simulation,
  climate: { temperature: number; rainfall: number; droughtFrequency: number; stormFrequency: number },
): DisasterType | null {
  const temp = climate.temperature;
  const wet = climate.rainfall;
  const weights: [DisasterType, number][] = [
    ["drought", climate.droughtFrequency * 2],
    ["storm", climate.stormFrequency * 2],
    ["flood", wet * 1.5],
    ["wildfire", (1 - wet) * (0.5 + Math.max(0, temp)) * 1.2],
    ["earthquake", 0.3],
  ];
  let total = 0;
  for (const [, w] of weights) total += w;
  let roll = sim.rng() * total;
  for (const [type, w] of weights) {
    roll -= w;
    if (roll < 0) return type;
  }
  return null;
}

/** Applies one day of a disaster's effects to its region and people. */
function applyDisasterEffect(sim: Simulation, disaster: Disaster): void {
  const { world, config } = sim;
  const size = config.weatherRegionSize;
  const [rx, ry] = regionKeyToInts(disaster.regionKey);

  if (disaster.type === "drought") {
    world.disasterRegrow.set(disaster.regionKey, 0.2);
  } else {
    world.disasterRegrow.delete(disaster.regionKey);
  }

  // Damage food and materials in the region.
  if (disaster.type === "flood" || disaster.type === "wildfire" || disaster.type === "storm") {
    for (let y = ry * size; y < (ry + 1) * size && y < world.height; y++) {
      for (let x = rx * size; x < (rx + 1) * size && x < world.width; x++) {
        if (!world.walkable(x, y)) continue;
        const destroy = disaster.type === "storm" ? 0.3 : 0.5;
        if (world.food[y][x] > 0 && sim.rng() < destroy * disaster.intensity) {
          world.food[y][x] = Math.max(0, world.food[y][x] - 1);
        }
      }
    }
  }
  if (disaster.type === "wildfire" || disaster.type === "earthquake") {
    for (const node of world.resources) {
      if (node.quantity <= 0) continue;
      const nodeRegion = regionKeyOf(node.x, node.y, size);
      if (nodeRegion !== disaster.regionKey) continue;
      if (disaster.type === "wildfire" && node.type === "wood") node.quantity = 0;
      if (disaster.type === "earthquake") node.quantity = Math.max(0, node.quantity * (1 - 0.4 * disaster.intensity));
    }
  }

  // Hurt the people caught in it.
  const damage = HEALTH_DAMAGE[disaster.type];
  if (damage > 0) {
    for (const agent of sim.agents) {
      if (!agent.alive) continue;
      if (regionKeyOf(agent.x, agent.y, size) !== disaster.regionKey) continue;
      if (chance(sim.rng, disaster.intensity)) {
        agent.health = Math.max(0, agent.health - damage);
        if (disaster.type === "storm") agent.energy = Math.max(0, agent.energy - 10);
      }
    }
  }

  // A wildfire can leap into a neighbouring region.
  if (disaster.type === "wildfire" && chance(sim.rng, 0.15)) {
    const spreadTo = spreadTarget(sim, disaster, size, rx, ry);
    if (spreadTo && !world.activeDisasters.some((d) => d.regionKey === spreadTo && d.type === "wildfire" && d.endedDay === null)) {
      const center = regionCenter(spreadTo, size);
      world.activeDisasters.push({
        id: ++sim.disasterSeq,
        type: "wildfire",
        regionKey: spreadTo,
        x: center.x,
        y: center.y,
        startDay: sim.day,
        duration: BASE_DURATION.wildfire,
        intensity: disaster.intensity * 0.8,
        endedDay: null,
      });
      sim.logEvent("wildfire_started", `The wildfire spread into ${spreadTo}`, undefined);
    }
  }
}

function spreadTarget(sim: Simulation, disaster: Disaster, size: number, rx: number, ry: number): string | null {
  const [dx, dy] = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const)[Math.floor(sim.rng() * 4)];
  const nx = rx + dx;
  const ny = ry + dy;
  if (nx < 0 || ny < 0 || nx >= Math.ceil(sim.world.width / size) || ny >= Math.ceil(sim.world.height / size)) return null;
  return `${nx},${ny}`;
}

function endDisaster(sim: Simulation, disaster: Disaster): void {
  disaster.endedDay = sim.day;
  sim.world.disasterRegrow.delete(disaster.regionKey);
  sim.disasterEvents++;
  sim.logEvent("disaster_ended", `The ${disaster.type} in region ${disaster.regionKey} ended`, undefined, disaster.id);
}

/** Count of active disasters, by type (for stats). */
export function activeDisasterCounts(sim: Simulation): Record<DisasterType, number> {
  const out: Record<DisasterType, number> = { flood: 0, drought: 0, wildfire: 0, storm: 0, earthquake: 0 };
  for (const d of sim.world.activeDisasters) if (d.endedDay === null) out[d.type]++;
  return out;
}

export { regionKeyToInts };

/** Re-export so observers can classify disasters without importing internals. */
export type { RNG };
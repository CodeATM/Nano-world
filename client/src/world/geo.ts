/**
 * geo.ts — Pure visualization-side world model.
 *
 * The simulation remains the source of truth (water[], food[], resources,
 * snapshot entities). This module derives the *visual* geography from that
 * data plus deterministic, seeded cosmetic relief — it never invents
 * geography the engine does not have, and it has no dependency on any
 * renderer (PixiJS, Three.js or otherwise).
 *
 * Produces, for one world:
 *   - a land elevation field (ridged noise → mountain ranges + rare peaks)
 *   - biome base colors (elevation + latitude temperature + moisture/food)
 *   - water depth + coastline
 *   - rivers (steepest-descent flow accumulation draining into real water)
 *   - forest cells (moisture + wood resources)
 *   - a world→cell coordinate transform and terrain height sampling
 */
import type { TerrainWorld } from "../lib/types.ts";
import {
  simulationToWorld,
  cellHeightAt,
  terrainHeightAt,
  worldToSimulation,
  worldBounds,
  worldCenter,
} from "./coordinateTransform.ts";

// Backwards-compatible aliases for the canonical coordinate helpers (the
// single source of truth now lives in ./coordinateTransform.ts, spec §7-8).
export const cellToWorld = simulationToWorld;
export const cellHeight = cellHeightAt;
export const heightAt = terrainHeightAt;
export { worldToSimulation, worldBounds, worldCenter };

export interface GeoModel {
  width: number;
  height: number;
  seed: number;
  /** Per-cell land elevation 0..1 (0 on water). */
  elev: Float32Array;
  /** 1 = water. */
  water: Uint8Array;
  /** 0..DEPTH_CAP for water cells (0 on land). */
  waterDepth: Uint8Array;
  /** 1 = land cell bordering water. */
  coast: Uint8Array;
  /** 0 none, 1 wood, 2 stone. */
  resourceMask: Uint8Array;
  food: number[];
  foodMax: number;
  /** River channel segments (cell → downstream neighbour). */
  rivers: { x: number; y: number; ox: number; oy: number; order: number }[];
  /** Cells that should grow trees, with a per-cell random scale seed. */
  forestCells: { x: number; y: number; s: number; d: number }[];
  /** Visual height exaggeration (world units per unit of elevation). */
  heightAmp: number;
  /** Y of the water surface. */
  waterLevel: number;
}

const DEPTH_CAP = 4;
const WORLD_SEED = 847291;

// ---- deterministic noise ----------------------------------------------------

function hash2(x: number, y: number, seed: number): number {
  let h = seed;
  h = Math.imul(h ^ (x + 0x9e3779b9), 0x85ebca6b);
  h = Math.imul(h ^ (y + 0xc2b2ae35), 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x165667b1);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number, freq: number): number {
  const fx = x * freq;
  const fy = y * freq;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const v00 = hash2(x0, y0, seed);
  const v10 = hash2(x0 + 1, y0, seed);
  const v01 = hash2(x0, y0 + 1, seed);
  const v11 = hash2(x0 + 1, y0 + 1, seed);
  const a = v00 + (v10 - v00) * sx;
  const b = v01 + (v11 - v01) * sx;
  return a + (b - a) * sy;
}

function fbm(x: number, y: number, seed: number, freq: number): number {
  return (
    0.55 * valueNoise(x, y, seed, freq) +
    0.27 * valueNoise(x, y, seed, freq * 1.9) +
    0.18 * valueNoise(x, y, seed, freq * 4.1)
  );
}

function ridged(x: number, y: number, seed: number, freq: number): number {
  let sum = 0;
  let amp = 1;
  let max = 0;
  let f = freq;
  for (let o = 0; o < 3; o++) {
    const n = 1 - Math.abs(2 * valueNoise(x, y, seed + o * 101, f) - 1);
    sum += n * n * amp;
    max += amp;
    amp *= 0.55;
    f *= 2.2;
  }
  return sum / max;
}

export function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// ---- biome colours -----------------------------------------------------------

export type RGB = [number, number, number];

const SAND: RGB = [0.79, 0.69, 0.47];
const DESERT: RGB = [0.84, 0.71, 0.46];
const SAVANNA: RGB = [0.71, 0.64, 0.38];
const GRASSLAND: RGB = [0.48, 0.55, 0.32];
const PLAIN: RGB = [0.55, 0.56, 0.35];
const FOREST: RGB = [0.26, 0.39, 0.19];
const RAINFOREST: RGB = [0.17, 0.32, 0.17];
const TUNDRA: RGB = [0.6, 0.61, 0.5];
const ICE: RGB = [0.87, 0.9, 0.92];
const ROCK: RGB = [0.43, 0.42, 0.36];
const SNOW: RGB = [0.91, 0.93, 0.95];

function mixColor(a: RGB, b: RGB, t: number): RGB {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

/** Latitude temperature: 1 at the equator band, 0 at the poles (elevation lapse). */
function temperatureAt(y: number, height: number, elev: number): number {
  const lat = 1 - Math.abs(y / Math.max(1, height - 1) - 0.5) * 2;
  return Math.max(0, Math.min(1, lat - elev * 0.38));
}

/**
 * Biome base colour for a cell, 0..1 floats. Mirrors the (tuned) terrain
 * palette: desert → savanna → grassland → forest → rainforest by moisture,
 * tundra/ice by latitude, rock/snow by elevation. No hard rectangular bands.
 */
export function biomeColor(geo: Pick<GeoModel, "width" | "height" | "water" | "elev" | "coast" | "resourceMask" | "foodMax">, i: number, food: number): RGB {
  const width = geo.width;
  const height = geo.height;
  const x = i % width;
  const y = Math.floor(i / width);
  const mask = geo.resourceMask[i] ?? 0;
  const el = geo.elev[i] ?? 0;
  const temp = temperatureAt(y, height, el);
  const moist = Math.min(1, Math.max(0, 0.55 * (food / Math.max(1, geo.foodMax)) + 0.45 * valueNoise(x, y, 977 + width, 1 / 18)));

  let col: RGB;
  if (geo.coast[i]) {
    col = mixColor(SAND, DESERT, valueNoise(x, y, 11 + width, 1 / 5) * 0.4);
  } else if (mask === 2) {
    col = ROCK;
  } else if (el >= 0.86) {
    col = mixColor(ROCK, SNOW, smoothstep(0.86, 0.93, el));
  } else if (el >= 0.6) {
    const slope = smoothstep(0.6, 0.82, el);
    const base = temp < 0.28 ? TUNDRA : ROCK;
    const green = mixColor(GRASSLAND, ROCK, smoothstep(0.55, 0.72, el));
    col = mixColor(green, base, slope);
  } else if (temp < 0.1) {
    col = mixColor(ICE, TUNDRA, smoothstep(0.05, 0.1, temp));
  } else if (temp < 0.26) {
    col = mixColor(TUNDRA, PLAIN, smoothstep(0.16, 0.26, temp));
  } else {
    const vegE = 1 - smoothstep(0.3, 0.58, el);
    const m = moist * (0.35 + 0.65 * vegE);
    col = mixColor(DESERT, SAVANNA, smoothstep(0.16, 0.28, m));
    col = mixColor(col, GRASSLAND, smoothstep(0.3, 0.42, m));
    col = mixColor(col, FOREST, smoothstep(0.48, 0.62, m));
    col = mixColor(col, RAINFOREST, smoothstep(0.7, 0.84, m) * smoothstep(0.45, 0.75, temp));
  }
  if (mask === 1) col = mixColor(col, FOREST, 0.45);
  return col;
}

// ---- model builder -----------------------------------------------------------

export function buildGeo(world: TerrainWorld): GeoModel {
  const { width, height } = world;
  const n = width * height;
  const seed = (WORLD_SEED ^ (width * 31) ^ (height * 17)) >>> 0;

  let foodMax = 1;
  for (let i = 0; i < n; i++) {
    const f = world.food[i] ?? 0;
    if (f > foodMax) foodMax = f;
  }

  const elev = new Float32Array(n);
  const water = new Uint8Array(n);
  const waterDepth = new Uint8Array(n);
  const coast = new Uint8Array(n);
  const resourceMask = new Uint8Array(n);
  for (let i = 0; i < n; i++) water[i] = world.water[i] ? 1 : 0;

  // elevation: rolling terrain + ridged ranges + fine detail (tuned curve)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (water[i]) continue;
      const reg = fbm(x, y, seed + 1, 1 / 26);
      const rng = ridged(x, y, seed + 2, 1 / 11);
      const det = valueNoise(x, y, seed + 3, 1 / 5);
      const m = 0.45 * reg + 0.35 * rng + 0.2 * det;
      // Contrast curve: gentle rolling plains in the lowlands, then a steep
      // climb into mountain ranges so the terrain reads as geography, not
      // a flat carpet. Water cells stay at 0.
      elev[i] = Math.max(
        0,
        Math.min(
          1,
          m < 0.42
            ? m * 0.55
            : m < 0.62
              ? 0.231 + (m - 0.42) * 1.1
              : 0.451 + (m - 0.62) * 2.6,
        ),
      );
    }
  }

  // distance-to-land (two sweeps, capped)
  const INF = 99;
  for (let i = 0; i < n; i++) waterDepth[i] = water[i] ? INF : 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (!waterDepth[i]) continue;
      let d = waterDepth[i]!;
      if (x > 0) d = Math.min(d, waterDepth[i - 1]! + 1);
      if (y > 0) d = Math.min(d, waterDepth[i - width]! + 1);
      waterDepth[i] = d;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (!waterDepth[i]) continue;
      let d = waterDepth[i]!;
      if (x < width - 1) d = Math.min(d, waterDepth[i + 1]! + 1);
      if (y < height - 1) d = Math.min(d, waterDepth[i + width]! + 1);
      waterDepth[i] = Math.min(d, DEPTH_CAP);
    }
  }

  // coast
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (water[i]) continue;
      const left = x > 0 && water[i - 1];
      const right = x < width - 1 && water[i + 1];
      const up = y > 0 && water[i - width];
      const down = y < height - 1 && water[i + width];
      if (left || right || up || down) coast[i] = 1;
    }
  }

  // resource influence discs
  for (const r of world.resources) {
    const mask = r.type === "stone" ? 2 : 1;
    const radius = r.type === "stone" ? 3 : 4;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dy * dy > radius * radius) continue;
        const x = r.x + dx;
        const y = r.y + dy;
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = y * width + x;
        if (water[i]) continue;
        resourceMask[i] = mask;
      }
    }
  }

  const rivers = computeRivers(width, height, water, elev);

  // forest cells: moisture → dense vegetation, or wood resource patches
  const forestCells: { x: number; y: number; s: number; d: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (water[i]) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    const moist = Math.min(1, Math.max(0, 0.55 * (world.food[i]! / Math.max(1, foodMax)) + 0.45 * valueNoise(x, y, 977 + width, 1 / 18)));
    const el = elev[i] ?? 0;
    const vegE = 1 - smoothstep(0.3, 0.58, el);
    const m = moist * (0.35 + 0.65 * vegE);
    const foresty = resourceMask[i] === 1 || m >= 0.52;
    // d (0..1) drives tree density: wood patches are dense, otherwise the
    // wetter the forest the more trees per cell (clusters in humid valleys).
    const d = resourceMask[i] === 1 ? 0.55 + hash2(x, y, seed + 9) * 0.45 : smoothstep(0.5, 0.86, m);
    if (foresty) forestCells.push({ x, y, s: hash2(x, y, seed + 71), d });
  }

  return {
    width,
    height,
    seed,
    elev,
    water,
    waterDepth,
    coast,
    resourceMask,
    food: world.food,
    foodMax,
    rivers,
    forestCells,
    heightAmp: Math.min(width, height) * 0.2,
    waterLevel: 0,
  };
}

/** Rivers: steepest-descent flow accumulation draining into real water. */
function computeRivers(
  width: number,
  height: number,
  water: Uint8Array,
  elev: Float32Array,
): { x: number; y: number; ox: number; oy: number; order: number }[] {
  const n = width * height;
  const flowTo = new Int32Array(n).fill(-1);
  const acc = new Uint32Array(n);
  const drains = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (water[i]) {
      drains[i] = 1;
      continue;
    }
    acc[i] = 1;
    const x = i % width;
    const y = Math.floor(i / width);
    let best = -1;
    let bestE = elev[i] ?? 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const j = ny * width + nx;
        const ej = water[j] ? 0 : (elev[j] ?? 0);
        if (ej < bestE) {
          bestE = ej;
          best = j;
        }
      }
    }
    if (best >= 0 && bestE < (elev[i] ?? 0) - 1e-4) flowTo[i] = best;
  }

  const buckets: number[][] = [];
  for (let b = 0; b < 33; b++) buckets.push([]);
  for (let i = 0; i < n; i++) {
    if (water[i]) continue;
    buckets[Math.min(32, Math.floor((elev[i] ?? 0) * 32))]!.push(i);
  }
  for (let b = 32; b >= 0; b--) {
    for (const i of buckets[b]!) {
      const f = flowTo[i] ?? -1;
      if (f >= 0) {
        acc[f] = (acc[f] ?? 0) + (acc[i] ?? 0);
        drains[i] = drains[f]!;
      }
    }
  }

  const rivers: { x: number; y: number; ox: number; oy: number; order: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (water[i] || !drains[i] || acc[i]! < 5) continue;
    const order = Math.min(6, Math.floor(Math.log2(Math.max(1, acc[i]! - 4))));
    const f = flowTo[i] ?? -1;
    if (f >= 0) {
      rivers.push({ x: i % width, y: Math.floor(i / width), ox: f % width, oy: Math.floor(f / width), order });
    }
  }
  return rivers;
}
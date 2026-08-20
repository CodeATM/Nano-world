/**
 * coordinateTransform.ts — The single, authoritative coordinate mapping between
 * the simulation grid and Three.js world space (V1 Final spec §7-8).
 *
 * There is exactly ONE world boundary — the simulation's grid
 * (0..width-1, 0..height-1) — and exactly ONE mapping into 3D space:
 *
 *   sim x  ->  world X
 *   sim y  ->  world Z
 *   terrain height  ->  world Y (via the geo elevation field)
 *
 * The world is centred on the origin. Every renderer feature (terrain,
 * water, settlements, people, overlays, minimap, picking) must go through
 * these helpers so the visual layer can never drift from the simulation.
 */
import type { GeoModel } from "./geo.ts";

/** World-space bounds of the whole simulation grid. */
export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
}

/** Simulation cell centre (cx, cy) → world-space (x, z). */
export function simulationToWorld(
  geo: Pick<GeoModel, "width" | "height">,
  cx: number,
  cy: number,
): [number, number] {
  return [cx - (geo.width - 1) / 2, cy - (geo.height - 1) / 2];
}

/** World-space (x, z) → nearest simulation cell, clamped to the grid. */
export function worldToSimulation(
  geo: Pick<GeoModel, "width" | "height">,
  wx: number,
  wz: number,
): [number, number] {
  const cx = Math.round(wx + (geo.width - 1) / 2);
  const cy = Math.round(wz + (geo.height - 1) / 2);
  return [
    Math.max(0, Math.min(geo.width - 1, cx)),
    Math.max(0, Math.min(geo.height - 1, cy)),
  ];
}

/** Terrain height (world units) at a simulation cell index. Water dips below the surface. */
export function cellHeightAt(geo: GeoModel, i: number): number {
  if (geo.water[i]) return geo.waterLevel - 1.2 - (geo.waterDepth[i] ?? 0) * 0.35;
  return (geo.elev[i] ?? 0) * geo.heightAmp;
}

/** Bilinear terrain height (world units) at any world-space (x, z). Periodic: wraps at the tile edges. */
export function terrainHeightAt(geo: GeoModel, x: number, z: number): number {
  const gx = wrapContinuous(x + (geo.width - 1) / 2, geo.width);
  const gz = wrapContinuous(z + (geo.height - 1) / 2, geo.height);
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const tx = gx - x0;
  const tz = gz - z0;
  const w = geo.width;
  const h = geo.height;
  const cl = (cx: number, cz: number) => cellHeightAt(geo, wrapCellIndex(cx, cz, w, h));
  const h00 = cl(x0, z0);
  const h10 = cl(x0 + 1, z0);
  const h01 = cl(x0, z0 + 1);
  const h11 = cl(x0 + 1, z0 + 1);
  return h00 * (1 - tx) * (1 - tz) + h10 * tx * (1 - tz) + h01 * (1 - tx) * tz + h11 * tx * tz;
}

/** World-space extents of the simulation grid. */
export function worldBounds(geo: Pick<GeoModel, "width" | "height">): WorldBounds {
  const minX = -(geo.width - 1) / 2;
  const minZ = -(geo.height - 1) / 2;
  return {
    minX,
    maxX: (geo.width - 1) / 2,
    minZ,
    maxZ: (geo.height - 1) / 2,
    width: geo.width,
    height: geo.height,
  };
}

/** Centre of the simulation grid in world space (always the origin). */
export function worldCenter(): [number, number] {
  return [0, 0];
}

// ---- toroidal wrap (visualization layer) ------------------------------------
// The simulation keeps a hard rectangular grid, but the VISUAL world is a
// seamless torus: a tile with period (width, height) in world units. Every
// height/colour/sampling query wraps, so panning across any edge continues
// into the same world with no visible border.

/** Wraps a continuous coordinate into [0, size) (toroidal period). */
export function wrapContinuous(v: number, size: number): number {
  const m = v % size;
  return m < 0 ? m + size : m;
}

/** Wraps an (x, y) grid coordinate into [0,w)×[0,h) and returns the cell index. */
export function wrapCellIndex(cx: number, cy: number, w: number, h: number): number {
  const wx = ((Math.round(cx) % w) + w) % w;
  const wy = ((Math.round(cy) % h) + h) % h;
  return wy * w + wx;
}

/** World-space period of the toroidal tile (world units per wrap). */
export function wrapPeriod(geo: Pick<GeoModel, "width" | "height">): { x: number; z: number } {
  return { x: geo.width, z: geo.height };
}

/**
 * How far (in world units) the visual world extends beyond the simulation
 * grid on each side. The renderer extends the terrain/water mesh by this
 * margin and duplicates edge-near content, so a wrapped camera never sees a
 * void at the "edge" of the tile.
 */
export function wrapMargin(geo: Pick<GeoModel, "width" | "height">): number {
  const m = Math.ceil(Math.min(geo.width, geo.height) * 0.26);
  return Math.max(8, m);
}
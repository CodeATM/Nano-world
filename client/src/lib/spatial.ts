/**
 * spatial.ts — Spatial index abstraction for the world.
 *
 * A uniform-grid spatial index maps world cells to the agent indices standing
 * on them. This is the single place the renderer asks "what is near (x,y)?",
 * so a future renderer (RBush, quadtree, ...) can swap in without touching
 * the scene code. For V1/V2 entity counts (~1k–10k) a grid is fastest.
 */

export interface SpatialQuery {
  x: number;
  y: number;
  radius: number;
}

/** Indexes agent positions (flat [x,y,...] snapshots) into a uniform grid. */
export class AgentGrid {
  private readonly width: number;
  private readonly height: number;
  private readonly cell: number;
  private readonly cols: number;
  private readonly rows: number;
  private buckets: Int32Array[];
  private agentCount = 0;

  constructor(width: number, height: number, cell = 1) {
    this.width = width;
    this.height = height;
    this.cell = cell;
    this.cols = Math.max(1, Math.ceil(width / cell));
    this.rows = Math.max(1, Math.ceil(height / cell));
    this.buckets = new Array<Int32Array>(this.cols * this.rows);
    for (let i = 0; i < this.buckets.length; i++) this.buckets[i] = new Int32Array(0);
  }

  private key(cx: number, cy: number): number {
    return cy * this.cols + cx;
  }

  private static min(a: number, b: number): number {
    return a < b ? a : b;
  }

  /** Rebuild from a flat snapshot: [x0,y0,f0, x1,y1,f1, ...]. */
  rebuild(flat: number[]): void {
    for (let i = 0; i < this.buckets.length; i++) this.buckets[i] = new Int32Array(0);
    const n = flat.length / 3;
    this.agentCount = n;
    const scratch = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const x = flat[i * 3]!;
      const y = flat[i * 3 + 1]!;
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) continue;
      scratch[i] = i + 1;
      const cx = AgentGrid.min(this.cols - 1, Math.floor(x / this.cell));
      const cy = AgentGrid.min(this.rows - 1, Math.floor(y / this.cell));
      const k = this.key(cx, cy);
      const bucket = this.buckets[k]!;
      const grow = new Int32Array(bucket.length + 1);
      grow.set(bucket);
      grow[bucket.length] = i;
      this.buckets[k] = grow;
    }
  }

  /** All agent indices whose position is within `radius` of (x, y). */
  query(x: number, y: number, radius: number): Int32Array {
    const r = Math.ceil(radius / this.cell);
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    const result: number[] = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const kx = cx + dx;
        const ky = cy + dy;
        if (kx < 0 || ky < 0 || kx >= this.cols || ky >= this.rows) continue;
        for (const idx of this.buckets[this.key(kx, ky)]!) {
          result.push(idx);
        }
      }
    }
    const out = new Int32Array(result.length);
    for (let i = 0; i < result.length; i++) out[i] = result[i]!;
    return out;
  }

  /** Nearest agent index within `radius`, or -1. */
  nearest(x: number, y: number, radius: number, flat: number[]): number {
    const candidates = this.query(x, y, radius);
    let best = -1;
    let bestD2 = radius * radius;
    for (let i = 0; i < candidates.length; i++) {
      const idx = candidates[i]!;
      const ax = flat[idx * 3]!;
      const ay = flat[idx * 3 + 1]!;
      const dx = ax - x;
      const dy = ay - y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD2) {
        bestD2 = d2;
        best = idx;
      }
    }
    return best;
  }

  get count(): number {
    return this.agentCount;
  }
}

/** A tiny spatial index for entity groups (settlements, groups, polities, ...). */
export class EntityGrid<T> {
  private readonly cell: number;
  private readonly buckets = new Map<number, T[]>();
  private readonly xOf: (e: T) => number;
  private readonly yOf: (e: T) => number;

  constructor(cell: number, xOf: (e: T) => number, yOf: (e: T) => number) {
    this.cell = cell;
    this.xOf = xOf;
    this.yOf = yOf;
  }

  private keyOf(x: number, y: number): number {
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    return (cx + 1_000_000) * 10_000 + (cy + 1_000_000);
  }

  insert(e: T): void {
    const k = this.keyOf(this.xOf(e), this.yOf(e));
    const list = this.buckets.get(k);
    if (list) list.push(e);
    else this.buckets.set(k, [e]);
  }

  /** All entities within `radius` of (x, y). */
  query(x: number, y: number, radius: number): T[] {
    const r = Math.ceil(radius / this.cell);
    const cx = Math.floor(x / this.cell);
    const cy = Math.floor(y / this.cell);
    const out: T[] = [];
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const list = this.buckets.get(this.keyOf((cx + dx) * this.cell, (cy + dy) * this.cell));
        if (list) out.push(...list);
      }
    }
    return out;
  }

  clear(): void {
    this.buckets.clear();
  }
}
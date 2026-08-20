/**
 * world.ts — The grid world.
 *
 * The world is a rectangular grid of cells. Each cell is either water or
 * land, and every land cell can hold any number of food units (up to a cap).
 *
 * It answers the questions the simulation needs:
 *   - Where is this agent?   -> agents store (x, y), cells are (x, y) too
 *   - Is this cell land/water? -> isWater() / walkable()
 *   - Is there food here?      -> foodAt()
 *   - How much food exists?    -> totalFood()
 *   - Can the agent move here? -> walkable() + inBounds()
 *
 * Terrain is generated deterministically from the seed: we drop a few
 * "blobs" of water onto the grid with a random walk. No sophisticated
 * terrain generation — Phase 1 only needs land and water.
 */

import type { Config } from "./config.ts";
import { randomInt, choice } from "./rng.ts";
import type { RNG } from "./rng.ts";
import { spawnResourceNodes } from "./resource.ts";
import type { ResourceNode, ResourceType } from "./resource.ts";
import { MATERIAL_RESOURCE_TYPES } from "./resource.ts";
import type { WeatherState } from "./weather-types.ts";
import { neutralWeather } from "./weather-types.ts";
import type { ClimateState } from "./climate-types.ts";
import { neutralClimate } from "./climate-types.ts";
import type { Disaster } from "./disasters.ts";
import { regionKeyOf } from "./regions.ts";

/** Side length (cells) of the spatial buckets used to find nearby nodes. */
const RESOURCE_CELL = 8;

export class World {
  /** True = water. Indexed as water[y][x]. */
  water: boolean[][];
  /** Units of food per cell. Indexed as food[y][x]. */
  food: number[][];
  /** Material resource nodes (wood/stone). Positions never change. */
  resources: ResourceNode[] = [];
  readonly width: number;
  readonly height: number;

  // ---- Phase 6: weather / climate / disasters -------------------------------
  /** Daily weather per region ("rx,ry" -> state). */
  weather = new Map<string, WeatherState>();
  /** Slow-moving climate per region ("rx,ry" -> state). */
  climate = new Map<string, ClimateState>();
  /** Active disasters (flood, drought, wildfire, storm, earthquake). */
  activeDisasters: Disaster[] = [];
  /** Drought-affected regions: "rx,ry" -> food regrowth multiplier. */
  disasterRegrow = new Map<string, number>();

  // ---- Phase 7: infrastructure ---------------------------------------------------
  /** Cells with roads: moving through them costs less energy. */
  roadCells = new Set<string>();
  /** Cells with bridges: normally-water cells that become walkable. */
  bridgeCells = new Set<string>();
  /** Cells with irrigation: food regrows faster there. */
  irrigationCells = new Set<string>();

  /** Food cells changed since the last observer drain (x, y, new value). */
  private foodChanges: { x: number; y: number; value: number }[] = [];
  /** Resource node quantity changes since the last observer drain. */
  private resourceChanges: { id: number; type: ResourceType; quantity: number }[] = [];
  /** Spatial buckets of resource nodes for cheap "what is near (x,y)" lookups. */
  private resourceIndex = new Map<string, ResourceNode[]>();

  /**
   * Creates and fully generates a world (terrain + initial food + resource
   * nodes). Everything is driven by the shared seeded rng, so the world is
   * reproducible for a given config.
   */
  constructor(config: Config, rng: RNG, options: { spawnResources?: boolean } = {}) {
    this.width = config.width;
    this.height = config.height;
    this.water = this.#blankGrid(false);
    this.food = this.#blankGrid(0);
    this.#generateTerrain(config, rng);
    this.#spawnFood(config, rng);
    if (options.spawnResources !== false) {
      this.resources = spawnResourceNodes(config, this, rng);
      this.#indexResources();
    }
  }

  /**
   * Test helper: an empty world (all land, no food, no resources) so tests
   * can build precise scenarios (e.g. food at exactly one known cell).
   */
  static empty(config: Config): World {
    const w = new World({ ...config, initialFood: 0 }, () => 0, { spawnResources: false });
    for (let y = 0; y < w.height; y++) {
      for (let x = 0; x < w.width; x++) w.water[y][x] = false;
      for (let x = 0; x < w.width; x++) w.food[y][x] = 0;
    }
    w.resources = [];
    w.resourceIndex.clear();
    return w;
  }

  #blankGrid<T>(value: T): T[][] {
    return Array.from({ length: this.height }, () =>
      Array.from({ length: this.width }, () => value),
    );
  }

  /**
   * Creates water. Strategy: repeatedly place a short random-walk "blob" of
   * water cells until roughly `waterFraction` of the grid is covered. Simple,
   * seeded, and produces connected-looking lakes rather than scattered dots.
   */
  #generateTerrain(config: Config, rng: RNG): void {
    const target = Math.floor(this.width * this.height * config.waterFraction);
    let placed = 0;
    let attempts = 0;
    while (placed < target && attempts < target * 10) {
      attempts++;
      let x = randomInt(rng, 0, this.width - 1);
      let y = randomInt(rng, 0, this.height - 1);
      const steps = randomInt(rng, 3, 10);
      for (let i = 0; i < steps; i++) {
        if (y >= 0 && y < this.height && x >= 0 && x < this.width && !this.water[y][x]) {
          this.water[y][x] = true;
          placed++;
        }
        x = Math.max(0, Math.min(this.width - 1, x + choice(rng, [-1, 0, 1])));
        y = Math.max(0, Math.min(this.height - 1, y + choice(rng, [-1, 0, 1])));
      }
    }
  }

  /**
   * Scatters `initialFood` units onto random land cells.
   * Food never spawns on water, and a cell cannot exceed the per-tile cap.
   */
  #spawnFood(config: Config, rng: RNG): void {
    let placed = 0;
    let attempts = 0;
    // attempts guard keeps this from looping forever if every land cell is capped.
    while (placed < config.initialFood && attempts < config.initialFood * 100) {
      attempts++;
      const x = randomInt(rng, 0, this.width - 1);
      const y = randomInt(rng, 0, this.height - 1);
      if (!this.water[y][x] && this.food[y][x] < config.foodCapPerTile) {
        this.food[y][x]++;
        placed++;
      }
    }
  }

  // ---- Queries ------------------------------------------------------------

  /** True if (x, y) is inside the grid. Agents must never leave the world. */
  inBounds(x: number, y: number): boolean {
    return x >= 0 && x < this.width && y >= 0 && y < this.height;
  }

  /** True if the cell is water. */
  isWater(x: number, y: number): boolean {
    return this.water[y][x] === true;
  }

  /** True if an agent may stand here: inside the world and not water (bridges make water walkable). */
  walkable(x: number, y: number): boolean {
    if (!this.inBounds(x, y)) return false;
    if (!this.water[y][x]) return true;
    return this.bridgeCells.has(`${x},${y}`);
  }

  /** Infrastructure multiplier on movement cost (roads: -15%). */
  movementCostMultiplierAt(x: number, y: number): number {
    if (this.inBounds(x, y) && this.roadCells.has(`${x},${y}`)) return 0.85;
    return 1;
  }

  /** Units of food on a cell (0 for out-of-bounds cells). */
  foodAt(x: number, y: number): number {
    if (!this.inBounds(x, y)) return 0;
    return this.food[y][x];
  }

  /** Total food in the whole world. Used for statistics. */
  totalFood(): number {
    let total = 0;
    for (let y = 0; y < this.height; y++)
      for (let x = 0; x < this.width; x++) total += this.food[y][x];
    return total;
  }

  /** A uniformly random land cell. Used to place people and is always valid. */
  randomLandCell(rng: RNG): { x: number; y: number } {
    for (let attempt = 0; attempt < 100; attempt++) {
      const x = randomInt(rng, 0, this.width - 1);
      const y = randomInt(rng, 0, this.height - 1);
      if (!this.water[y][x]) return { x, y };
    }
    // Degenerate rng (e.g. tests passing a constant): fall back to the first
    // land cell in a deterministic scan rather than looping forever.
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (!this.water[y][x]) return { x, y };
      }
    }
    return { x: 0, y: 0 };
  }

  /**
   * Removes up to `amount` food from a cell. Returns how much was removed.
   * Called when a person eats.
   */
  eatFoodAt(x: number, y: number, amount: number): number {
    if (!this.inBounds(x, y)) return 0;
    const eaten = Math.min(amount, this.food[y][x]);
    if (eaten > 0) {
      this.food[y][x] -= eaten;
      this.foodChanges.push({ x, y, value: this.food[y][x] });
    }
    return eaten;
  }

  /**
   * Once per day: each land cell has a small chance to grow 1 new food
   * (capped per tile). The daily weather, the regional climate and any
   * active drought all scale that chance, so some places grow richer than
   * others. This is what makes the world renewable instead of a fixed
   * resource that runs out and kills everyone.
   */
  regrowFood(config: Config, rng: RNG): void {
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.water[y][x] || this.food[y][x] >= config.foodCapPerTile) continue;
        const mult =
          this.weatherRegrowAt(x, y, config.weatherRegionSize) *
          this.climateRegrowAt(x, y, config.weatherRegionSize) *
          this.disasterRegrowAt(x, y, config.weatherRegionSize) *
          this.irrigationRegrowAt(x, y);
        if (rng() < config.foodRegrowthPerDay * mult) {
          this.food[y][x]++;
          this.foodChanges.push({ x, y, value: this.food[y][x] });
        }
      }
    }
  }

  // ---- Phase 6 queries (weather / climate / disasters) ----------------------

  /** Today's weather at a cell (neutral weather if unset/unknown). */
  weatherAt(x: number, y: number, regionSize: number): WeatherState {
    return this.weather.get(regionKeyOf(x, y, regionSize)) ?? neutralWeather();
  }

  /** How much movement costs energy here today (weather tires you). */
  weatherEnergyMultiplierAt(x: number, y: number, regionSize: number): number {
    return this.weatherAt(x, y, regionSize).energyMultiplier;
  }

  /** Today's food-regrowth multiplier from the weather at a cell. */
  weatherRegrowAt(x: number, y: number, regionSize: number): number {
    return this.weatherAt(x, y, regionSize).regrowMultiplier;
  }

  /** Long-term food-regrowth multiplier from the climate at a cell. */
  climateRegrowAt(x: number, y: number, regionSize: number): number {
    const climate = this.climate.get(regionKeyOf(x, y, regionSize)) ?? neutralClimate();
    // 0.4 (very dry) .. 1.6 (very wet); a neutral climate (rainfall 0.5) is 1.
    return Math.max(0.2, Math.min(1.6, 0.4 + climate.rainfall * 1.2));
  }

  /** Disaster multiplier at a cell (a drought suppresses regrowth to 0.2). */
  disasterRegrowAt(x: number, y: number, regionSize: number): number {
    return this.disasterRegrow.get(regionKeyOf(x, y, regionSize)) ?? 1;
  }

  /** Irrigation multiplier: irrigated land grows food 50% faster. */
  irrigationRegrowAt(x: number, y: number): number {
    if (this.irrigationCells.has(`${x},${y}`)) return 1.5;
    return 1;
  }

  /** How pleasant the climate is here (0..1), used by migration. */
  climateDesirabilityAt(x: number, y: number, regionSize: number): number {
    const climate = this.climate.get(regionKeyOf(x, y, regionSize)) ?? neutralClimate();
    const tempScore = 1 - Math.abs(climate.temperature);
    const rainScore = 1 - Math.abs(climate.rainfall - 0.5) * 2;
    return Math.max(0, Math.min(1, tempScore * 0.6 + rainScore * 0.4));
  }

  /**
   * Returns the food cells that changed since the last call and clears the
   * list. This is observation-only: the viewer uses it to update the food
   * layer without resending the whole grid. It consumes no randomness, so
   * it never disturbs determinism.
   */
  drainFoodChanges(): { x: number; y: number; value: number }[] {
    const out = this.foodChanges;
    this.foodChanges = [];
    return out;
  }

  // ---- Material resources -------------------------------------------------

  #indexResources(): void {
    this.resourceIndex.clear();
    for (const node of this.resources) {
      const key = `${Math.floor(node.x / RESOURCE_CELL)},${Math.floor(node.y / RESOURCE_CELL)}`;
      let list = this.resourceIndex.get(key);
      if (!list) {
        list = [];
        this.resourceIndex.set(key, list);
      }
      list.push(node);
    }
  }

  /** Looks up a resource node by id (returns undefined if it no longer exists). */
  getResource(id: number): ResourceNode | undefined {
    return this.resources.find((n) => n.id === id);
  }

  /** Total quantity of one resource type across the whole world. */
  totalResource(type: ResourceType): number {
    if (type === "food") return this.totalFood();
    let total = 0;
    for (const node of this.resources) if (node.type === type) total += node.quantity;
    return total;
  }

  /**
   * The nearest non-depleted material resource node within `range`
   * (Manhattan distance), preferring wood before stone on ties. Uses the
   * spatial index so it does not scan every node for every query.
   */
  nearestResource(x: number, y: number, range: number): ResourceNode | null {
    let best: ResourceNode | null = null;
    let bestDist = Infinity;
    const bucketsToCheck = Math.ceil(range / RESOURCE_CELL) + 1;
    const cx = Math.floor(x / RESOURCE_CELL);
    const cy = Math.floor(y / RESOURCE_CELL);
    for (let i = -bucketsToCheck; i <= bucketsToCheck; i++) {
      for (let j = -bucketsToCheck; j <= bucketsToCheck; j++) {
        const list = this.resourceIndex.get(`${cx + i},${cy + j}`);
        if (!list) continue;
        for (const node of list) {
          if (node.quantity <= 0) continue;
          const d = Math.abs(node.x - x) + Math.abs(node.y - y);
          if (d > range) continue;
          const rank =
            node.type === "wood"
              ? 0
              : node.type === "stone"
                ? 1
                : 2;
          if (d < bestDist || (d === bestDist && rank < rankOf(best))) {
            bestDist = d;
            best = node;
          }
        }
      }
    }
    return best;
  }

  /** Removes up to `amount` from a node. Returns how much was actually removed. */
  gatherResource(node: ResourceNode, amount: number): number {
    if (node.quantity <= 0) return 0;
    const taken = Math.min(amount, node.quantity);
    node.quantity -= taken;
    if (taken > 0) {
      this.resourceChanges.push({ id: node.id, type: node.type, quantity: node.quantity });
    }
    return taken;
  }

  /**
   * Once per day each node regrows toward its maximum. A node regrows its
   * whole `regenPerDay` plus one extra unit with the fractional chance.
   * Stone regenerates not at all by default, so stone deposits genuinely
   * run out and stay gone — that scarcity is a driver of trade and travel.
   */
  regrowResources(config: Config, rng: RNG): void {
    for (const node of this.resources) {
      if (node.regenPerDay <= 0 || node.quantity >= node.maximumQuantity) continue;
      const whole = Math.floor(node.regenPerDay);
      const frac = node.regenPerDay - whole;
      let gain = whole;
      if (frac > 0 && rng() < frac) gain += 1;
      if (gain <= 0) continue;
      const before = node.quantity;
      node.quantity = Math.min(node.maximumQuantity, node.quantity + gain);
      if (node.quantity !== before) {
        this.resourceChanges.push({ id: node.id, type: node.type, quantity: node.quantity });
      }
    }
  }

  /** Resource quantity changes since the last call (observation only). */
  drainResourceChanges(): { id: number; type: ResourceType; quantity: number }[] {
    const out = this.resourceChanges;
    this.resourceChanges = [];
    return out;
  }

  /** A material resource type exists in the world at all (used by tests). */
  hasResourceType(type: ResourceType): boolean {
    return this.resources.some((n) => n.type === type);
  }
}

/** Rank used to prefer wood over stone when two nodes are equally close. */
function rankOf(node: ResourceNode | null): number {
  if (!node) return Infinity;
  return node.type === "wood" ? 0 : 1;
}

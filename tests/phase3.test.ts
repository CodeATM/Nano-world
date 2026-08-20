import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { World } from "../world.ts";
import { Agent } from "../agent.ts";
import { Simulation } from "../simulation.ts";
import { seededRng } from "../rng.ts";
import { spawnResourceNodes } from "../resource.ts";
import type { ResourceNode } from "../resource.ts";
import { considerMigrations } from "../migration.ts";
import { dailyTrade, tryTrade } from "../society.ts";
import { updateSettlements } from "../settlements.ts";
import { buildSnapshot, liveStats, experimentResult, agentDetail } from "../observe.ts";

// ===========================================================================
// Resources (world + resource model)
// ===========================================================================

test("spawnResourceNodes places both wood and stone in walkable clusters", () => {
  const config = makeConfig({ width: 40, height: 40, woodAmount: 240, stoneAmount: 120, seed: 11 });
  const world = new World(config, seededRng(config.seed));
  const nodes = spawnResourceNodes(config, world, seededRng(1));
  assert.ok(nodes.some((n) => n.type === "wood"), "should spawn wood");
  assert.ok(nodes.some((n) => n.type === "stone"), "should spawn stone");
  for (const n of nodes) {
    assert.ok(world.walkable(n.x, n.y), `node ${n.id} must sit on land`);
    assert.ok(n.quantity > 0 && n.quantity <= n.maximumQuantity);
  }
  // Roughly the configured totals (nodes split evenly across clusters).
  const wood = nodes.filter((n) => n.type === "wood").reduce((s, n) => s + n.quantity, 0);
  const stone = nodes.filter((n) => n.type === "stone").reduce((s, n) => s + n.quantity, 0);
  assert.equal(wood, 240);
  assert.equal(stone, 120);
});

test("World.empty has no resources", () => {
  const w = World.empty(makeConfig({ width: 10, height: 10 }));
  assert.equal(w.resources.length, 0);
  assert.equal(w.totalResource("wood"), 0);
  assert.equal(w.hasResourceType("wood"), false);
});

test("gatherResource reduces quantity, clamps to what exists, and drains changes", () => {
  const w = World.empty(makeConfig({ width: 10, height: 10 }));
  const node: ResourceNode = { id: 1, type: "wood", x: 5, y: 5, quantity: 10, maximumQuantity: 10, regenPerDay: 1 };
  w.resources.push(node);
  assert.equal(w.gatherResource(node, 3), 3);
  assert.equal(node.quantity, 7);
  assert.equal(w.gatherResource(node, 100), 7);
  assert.equal(node.quantity, 0);
  assert.equal(w.gatherResource(node, 5), 0, "depleted node yields nothing");
  const changes = w.drainResourceChanges();
  assert.equal(changes.length, 2, "gathering drains a change record each time");
});

test("regrowResources restores toward the maximum without overshooting", () => {
  const w = World.empty(makeConfig({ width: 10, height: 10 }));
  const node: ResourceNode = { id: 1, type: "wood", x: 5, y: 5, quantity: 2, maximumQuantity: 10, regenPerDay: 1 };
  w.resources.push(node);
  w.regrowResources(makeConfig(), seededRng(1));
  assert.equal(node.quantity, 3);
  w.regrowResources(makeConfig(), seededRng(1));
  w.regrowResources(makeConfig(), seededRng(1));
  assert.ok(node.quantity <= node.maximumQuantity, "never exceeds the maximum");
});

test("stone without regeneration stays depleted", () => {
  const w = World.empty(makeConfig({ width: 10, height: 10 }));
  const node: ResourceNode = { id: 1, type: "stone", x: 5, y: 5, quantity: 0, maximumQuantity: 10, regenPerDay: 0 };
  w.resources.push(node);
  w.regrowResources(makeConfig({ stoneRegenPerDay: 0 }), seededRng(1));
  assert.equal(node.quantity, 0);
});

test("nearestResource matches a brute-force scan and prefers wood on ties", () => {
  const config = makeConfig({ width: 30, height: 30, woodAmount: 300, stoneAmount: 300, seed: 21 });
  const w = new World(config, seededRng(config.seed));
  const brute = (x: number, y: number, range: number): number | null => {
    let best: number | null = null;
    let bestDist = Infinity;
    let bestRank = Infinity;
    for (const n of w.resources) {
      if (n.quantity <= 0) continue;
      const d = Math.abs(n.x - x) + Math.abs(n.y - y);
      if (d > range) continue;
      const rank = n.type === "wood" ? 0 : 1;
      if (d < bestDist || (d === bestDist && rank < bestRank)) {
        bestDist = d;
        bestRank = rank;
        best = n.id;
      }
    }
    return best;
  };
  for (const [x, y] of [[0, 0], [10, 12], [25, 3], [15, 15]] as [number, number][]) {
    assert.equal(w.nearestResource(x, y, 100)?.id ?? null, brute(x, y, 100), `scan from (${x},${y})`);
  }
  const depleted = w.resources.find((n) => n.type === "wood")!;
  const depletedId = depleted.id;
  depleted.quantity = 0;
  for (const [x, y] of [[0, 0], [10, 12], [25, 3]] as [number, number][]) {
    assert.notEqual(w.nearestResource(x, y, 100)?.id ?? null, depletedId, `depleted node skipped from (${x},${y})`);
  }
});

// ===========================================================================
// Gathering (agent behaviour)
// ===========================================================================

/** A fresh world with a known wood node and a person standing on it. */
function gathererSetup(overrides = {}) {
  const config = makeConfig({ width: 30, height: 30, population: 1, seed: 5, ...overrides });
  const world = new World(config, seededRng(config.seed));
  const node = world.resources.find((n) => n.type === "wood")!;
  const agent = new Agent(0, node.x, node.y, config, seededRng(1));
  agent.hunger = 0; // not hungry → may gather
  agent.energy = 100;
  return { config, world, node, agent };
}

test("a person standing at a wood node gathers fractionally each tick", () => {
  const { config, world, node, agent } = gathererSetup();
  const perTick = config.gatherRatePerDay / config.ticksPerDay;
  const result = agent.gather(world, config);
  assert.ok(result, "gather should happen when in range and not hungry");
  assert.equal(result!.type, "wood");
  assert.equal(result!.amount, perTick);
  assert.ok(Math.abs(node.quantity - (node.maximumQuantity - perTick)) < 0.001, "node quantity drops");
  assert.equal(agent.resourceCount("wood"), perTick);
});

test("a person gathers about the configured rate over a full day of ticks", () => {
  const { config, world, agent } = gathererSetup({ woodAmount: 10000, gatherRatePerDay: 12 });
  let total = 0;
  for (let t = 0; t < config.ticksPerDay; t++) {
    const r = agent.gather(world, config);
    if (r) total += r.amount;
  }
  assert.equal(Math.round(total), config.gatherRatePerDay, "full day of gathering ≈ gatherRatePerDay");
});

test("gathering is clamped by inventory capacity", () => {
  const { config, world, agent } = gathererSetup({ inventoryCapacityPerType: 5, gatherRatePerDay: 10 });
  let total = 0;
  for (let t = 0; t < 100 && agent.hasCapacity("wood", config); t++) {
    const r = agent.gather(world, config);
    if (r) total += r.amount;
  }
  assert.equal(agent.resourceCount("wood"), 5, "cannot carry past the capacity");
});

test("a hungry person does not gather", () => {
  const { config, world, agent } = gathererSetup();
  agent.hunger = 95; // well above the eat threshold
  assert.equal(agent.gather(world, config), null);
});

test("harvest stores ground food into the inventory (food becomes tradable)", () => {
  const config = makeConfig({ width: 10, height: 10, foodTargetStock: 10 });
  const world = World.empty(config);
  world.food[5][5] = 20;
  const agent = new Agent(0, 5, 5, config, seededRng(1));
  agent.hunger = 0;
  const stored = agent.harvest(world, config);
  assert.equal(stored, config.foodPerMeal);
  assert.equal(agent.resourceCount("food"), config.foodPerMeal);
  assert.equal(world.food[5][5], 20 - config.foodPerMeal);
});

test("eat consumes stored food before ground food", () => {
  const config = makeConfig({ width: 10, height: 10 });
  const world = World.empty(config);
  world.food[5][5] = 20;
  const agent = new Agent(0, 5, 5, config, seededRng(1));
  agent.hunger = 95;
  agent.inventory.set("food", 5);
  const ate = agent.eat(world, config);
  assert.ok(ate);
  assert.equal(agent.resourceCount("food"), 5 - config.foodPerMeal, "stored food eaten first");
  assert.equal(world.food[5][5], 20, "ground food untouched");
});

// ===========================================================================
// Migration
// ===========================================================================

/** An empty-fishbowl world where all food sits in the bottom-right region. */
function migrationSim() {
  const config = makeConfig({
    population: 1,
    width: 40,
    height: 40,
    woodAmount: 200,
    stoneAmount: 0,
    seed: 3,
  });
  const sim = new Simulation(config);
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) sim.world.food[y][x] = 0;
  }
  for (let y = 30; y < 40; y++) {
    for (let x = 30; x < 40; x++) sim.world.food[y][x] = 5;
  }
  const agent = sim.agents[0]!;
  agent.x = 2;
  agent.y = 2;
  agent.age = 25; // adult, no family
  agent.sex = "male";
  agent.energy = 100;
  return { sim, agent };
}

test("migration is disabled when migrationEnabled = 0", () => {
  const { sim } = migrationSim();
  sim.config.migrationEnabled = 0;
  considerMigrations(sim);
  assert.equal(sim.migrationsTotal, 0);
  assert.equal(sim.agents[0]!.migrationTarget, null);
});

test("a person in a food-poor region migrates toward the food-rich region", () => {
  const { sim, agent } = migrationSim();
  considerMigrations(sim);
  assert.ok(agent.migrationTarget, "an unhappy person should pick a destination");
  const d = Math.abs(agent.migrationTarget!.x - agent.x) + Math.abs(agent.migrationTarget!.y - agent.y);
  assert.ok(d > 10, "the destination should be far away (not the current cell)");
  assert.equal(sim.migrationsTotal, 1);
  assert.equal(sim.migrationsToday, 1);
});

test("a happy person with food underfoot does not migrate", () => {
  const { sim, agent } = migrationSim();
  agent.x = 35;
  agent.y = 35;
  considerMigrations(sim);
  assert.equal(agent.migrationTarget, null);
  assert.equal(sim.migrationsTotal, 0);
});

test("children never migrate", () => {
  const { sim, agent } = migrationSim();
  agent.age = 5;
  considerMigrations(sim);
  assert.equal(agent.migrationTarget, null);
  assert.equal(sim.migrationsTotal, 0);
});

test("an already-migrating person is not re-evaluated", () => {
  const { sim, agent } = migrationSim();
  agent.migrationTarget = { x: 10, y: 10 };
  considerMigrations(sim);
  assert.deepEqual(agent.migrationTarget, { x: 10, y: 10 });
  assert.equal(sim.migrationsTotal, 0);
});

test("a migrating person walks toward the destination each tick", () => {
  const { sim, agent } = migrationSim();
  agent.migrationTarget = { x: 35, y: 35 };
  const before = { x: agent.x, y: agent.y };
  const move = agent.decideMove(sim.world, sim.config, seededRng(1));
  assert.ok(move, "should move toward the target");
  assert.ok(Math.abs(agent.x + (move!.dx ?? 0) - 35) + Math.abs(agent.y + (move!.dy ?? 0) - 35) <
    Math.abs(before.x - 35) + Math.abs(before.y - 35), "each step should get closer");
});

// ===========================================================================
// Trade
// ===========================================================================

function tradePair(overrides = {}) {
  const sim = new Simulation(
    makeConfig({ population: 2, interactionProbabilityPerDay: 0, ...overrides }),
  );
  const a = sim.agents[0]!;
  const b = sim.agents[1]!;
  a.x = b.x = 5;
  a.y = b.y = 5;
  a.hunger = 0;
  b.hunger = 0;
  return { sim, a, b };
}

test("two people with complementary surpluses trade directly", () => {
  const { sim, a, b } = tradePair();
  // A has food surplus and needs wood; B has wood surplus and needs food.
  a.inventory.set("food", 20);
  b.inventory.set("wood", 20);
  const traded = tryTrade(sim, a, b);
  assert.ok(traded, "mutually beneficial trade should happen");
  assert.equal(sim.tradeCount, 1);
  assert.equal(sim.tradesToday, 1);
  assert.equal(sim.tradingPairs.size, 1);
  assert.ok(a.resourceCount("wood") > 0, "A received wood");
  assert.ok(b.resourceCount("food") > 0, "B received food");
  assert.ok(a.resourceCount("food") < 20, "A gave away some food surplus");
});

test("trade is disabled when tradeEnabled = 0", () => {
  const { sim, a, b } = tradePair({ tradeEnabled: 0 });
  a.inventory.set("food", 20);
  b.inventory.set("wood", 20);
  dailyTrade(sim);
  assert.equal(sim.tradeCount, 0);
});

test("people with no surplus never trade", () => {
  const { sim, a, b } = tradePair();
  // Both below their targets: nothing is surplus, so nobody has anything to give.
  a.inventory.set("food", 5);
  b.inventory.set("wood", 5);
  dailyTrade(sim);
  assert.equal(sim.tradeCount, 0);
});

test("trade strengthens the relationship and records memories", () => {
  const { sim, a, b } = tradePair();
  a.inventory.set("food", 20);
  b.inventory.set("wood", 20);
  tryTrade(sim, a, b);
  assert.ok(a.relationships.some((r) => r.agentId === b.id && r.strength > 0));
  assert.ok(a.memories.some((m) => m.type === "trade"));
  assert.ok(b.memories.some((m) => m.type === "trade"));
});

test("each person trades at most once per day", () => {
  const { sim, a, b } = tradePair();
  a.inventory.set("food", 100);
  b.inventory.set("wood", 100);
  dailyTrade(sim);
  assert.equal(sim.tradeCount, 1, "a pair completes exactly one trade in a day");
  assert.equal(sim.tradesToday, 1);
});

// ===========================================================================
// Settlements
// ===========================================================================

function settlementSim(overrides = {}) {
  const sim = new Simulation(
    makeConfig({
      population: 12,
      width: 20,
      height: 20,
      woodAmount: 0,
      stoneAmount: 0,
      settlementMinPopulation: 8,
      settlementPersistenceDays: 3,
      settlementDissolutionDays: 3,
      settlementRegionSize: 5,
      interactionProbabilityPerDay: 0,
      ...overrides,
    }),
  );
  // Herd everyone into one region.
  for (const agent of sim.agents) {
    agent.x = 5;
    agent.y = 5;
  }
  return sim;
}

test("a persistent cluster is detected as a settlement", () => {
  const sim = settlementSim();
  for (let d = 0; d < 3; d++) updateSettlements(sim);
  assert.equal(sim.settlements.length, 1, "one settlement after 3 qualifying days");
  assert.equal(sim.settlementFormations, 1);
  assert.equal(sim.activeSettlements(), 1);
  assert.ok(sim.eventRecords.some((e) => e.type === "settlement_detected"));
});

test("a region below the minimum population never becomes a settlement", () => {
  const sim = settlementSim({ population: 4 });
  for (let d = 0; d < 5; d++) updateSettlements(sim);
  assert.equal(sim.settlements.length, 0);
});

test("a settlement dissolves after the region empties out", () => {
  const sim = settlementSim();
  for (let d = 0; d < 3; d++) updateSettlements(sim);
  assert.equal(sim.activeSettlements(), 1);
  // Scatter everyone so no single region stays above the minimum — otherwise
  // the moved crowd would legitimately form a new settlement elsewhere.
  for (let i = 0; i < sim.agents.length; i++) {
    const agent = sim.agents[i]!;
    agent.x = 2 + (i % 4) * 5;
    agent.y = 2 + (i % 4) * 5;
  }
  for (let d = 0; d < 3; d++) updateSettlements(sim);
  assert.equal(sim.settlementDissolutions, 1);
  assert.equal(sim.activeSettlements(), 0, "dissolved settlements no longer count");
});

// ===========================================================================
// Observers see Phase 3 state
// ===========================================================================

test("liveStats reports Phase 3 aggregates", () => {
  const sim = new Simulation(makeConfig({ population: 10 }));
  sim.run(1);
  const s = liveStats(sim);
  assert.equal(typeof s.wood, "number");
  assert.equal(typeof s.stone, "number");
  assert.equal(typeof s.trades, "number");
  assert.equal(typeof s.migrations, "number");
  assert.equal(typeof s.migrating, "number");
  assert.equal(typeof s.settlements, "number");
});

test("buildSnapshot includes settlements and drains resource changes", () => {
  const sim = settlementSim();
  for (let d = 0; d < 3; d++) updateSettlements(sim);
  const snap = buildSnapshot(sim);
  assert.equal(snap.settlements.length, 1);
  assert.ok(Array.isArray(snap.resourceChanges));
  // Second snapshot: drained lists are empty.
  const again = buildSnapshot(sim);
  assert.equal(again.resourceChanges.length, 0);
});

test("experimentResult includes Phase 3 metrics", () => {
  const sim = new Simulation(makeConfig({ population: 10 }));
  sim.run(1);
  const r = experimentResult(sim, 10);
  assert.equal(typeof r.trades, "number");
  assert.equal(typeof r.migrations, "number");
  assert.equal(typeof r.settlementFormations, "number");
  assert.equal(typeof r.settlementDissolutions, "number");
  assert.equal(typeof r.settlements, "number");
  assert.equal(typeof r.resourcesRemaining.wood, "number");
  assert.equal(typeof r.resourcesRemaining.stone, "number");
});

test("agentDetail exposes inventory, region and trade partners", () => {
  const sim = new Simulation(makeConfig({ population: 1 }));
  const detail = agentDetail(sim, 0)!;
  assert.ok(detail, "agent should exist");
  assert.ok(Array.isArray(detail.inventory));
  assert.equal(typeof detail.region, "string");
  assert.ok(Array.isArray(detail.tradePartners));
});

test("day log rows carry Phase 3 daily fields", () => {
  const sim = new Simulation(makeConfig({ population: 10 }));
  sim.run(1);
  const row = sim.dailyLog[0]!;
  assert.equal(typeof row.wood, "number");
  assert.equal(typeof row.stone, "number");
  assert.equal(typeof row.tradesToday, "number");
  assert.equal(typeof row.migrationsToday, "number");
  assert.equal(typeof row.settlements, "number");
});

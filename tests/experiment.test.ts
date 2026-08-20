import { test } from "node:test";
import assert from "node:assert/strict";
import { ExperimentRegistry, randomSeed } from "../experiment.ts";
import { makeConfig } from "../config.ts";

test("registry creates and lists experiments", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("Test world", { population: 10 });
  assert.equal(registry.list().length, 1);
  assert.equal(registry.get(experiment.id)?.name, "Test world");
  assert.equal(experiment.status, "paused");
});

test("an experiment starts paused with a snapshot already available", () => {
  const { experiment } = new ExperimentRegistry().create("Fresh", { population: 10 });
  assert.equal(experiment.status, "paused");
  const snap = experiment.latest;
  assert.ok(snap, "constructor should record an initial snapshot");
  assert.equal(snap.agents.length, 10 * 3);
  assert.ok(snap.stats.living > 0);
});

test("step advances even while paused; advance only while running", () => {
  const { experiment } = new ExperimentRegistry().create("S", { population: 10 });
  experiment.step(24);
  assert.ok(experiment.sim.totalTicks === 24);
  const tick = experiment.sim.totalTicks;
  experiment.advance(24);
  assert.equal(experiment.sim.totalTicks, tick, "advance must be a no-op while paused");
  experiment.start();
  experiment.advance(24);
  assert.equal(experiment.sim.totalTicks, tick + 24);
});

test("restart rebuilds the world from the base config and lands paused", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("R", { population: 20, seed: 999 });
  experiment.start();
  experiment.advance(100);
  const seedPos = experiment.sim.agents[0].x;
  const overrides = experiment.applyOverrides({ foodRegrowthPerDay: 0.5 });
  assert.equal(overrides.rejected.length, 0);
  experiment.restart();
  assert.equal(experiment.status, "paused");
  assert.equal(experiment.sim.totalTicks, 0);
  // base config must not have been contaminated by the runtime override
  assert.equal(experiment.config.foodRegrowthPerDay, 0.08);
  assert.equal(experiment.sim.config.foodRegrowthPerDay, 0.08);
  void seedPos;
});

test("same seed + same config reproduces identically across restarts", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("D", { population: 30, seed: 4242 });
  experiment.start();
  experiment.advance(200);
  const dayLogA = experiment.sim.dailyLog.map((r) => r.living).join(",");
  const agentsA = experiment.sim.agents.map((a) => [a.x, a.y, a.health].join(":")).join("|");
  experiment.restart();
  experiment.start();
  experiment.advance(200);
  const dayLogB = experiment.sim.dailyLog.map((r) => r.living).join(",");
  const agentsB = experiment.sim.agents.map((a) => [a.x, a.y, a.health].join(":")).join("|");
  assert.equal(dayLogA, dayLogB);
  assert.equal(agentsA, agentsB);
});

test("run-until: population reaches zero completes the experiment", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("Death", {
    population: 5,
    initialFood: 0,
    foodRegrowthPerDay: 0,
    width: 20,
    height: 20,
  });
  experiment.setRunUntil({ operator: "and", conditions: [{ metric: "population", op: "<=", value: 0 }] });
  experiment.start();
  // advance far enough that everyone starves (no food, no regrowth)
  for (let i = 0; i < 300; i++) experiment.advance(24);
  assert.equal(experiment.status, "completed");
});

test("run-until: condition triggers a pause, not a silent death", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("Cond", {
    population: 10,
    initialFood: 0,
    foodRegrowthPerDay: 0,
    width: 20,
    height: 20,
  });
  experiment.setRunUntil({ operator: "and", conditions: [{ metric: "population", op: "<", value: 10 }] });
  experiment.start();
  // No food means a death is guaranteed quickly, so the condition must fire.
  let guard = 0;
  while (experiment.status === "running" && guard++ < 2000) experiment.advance(24);
  assert.ok(experiment.conditionTriggered, "condition should have triggered");
  assert.equal(experiment.status, "paused");
  assert.ok(experiment.completedAt !== null);
});

test("run-until: an empty spec never auto-stops", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("Never", { population: 10 });
  experiment.setRunUntil(null);
  experiment.start();
  experiment.advance(48);
  assert.equal(experiment.status, "running");
  experiment.pause();
});

test("runtime overrides are validated: immutable keys rejected", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("Lock", { population: 10 });
  const res = experiment.applyOverrides({ population: 500, foodRegrowthPerDay: 0.2 });
  assert.ok(res.rejected.includes("population"));
  assert.ok(res.applied.includes("foodRegrowthPerDay"));
  assert.equal(experiment.sim.config.foodRegrowthPerDay, 0.2);
  assert.equal(experiment.sim.agents.length, 10, "population must not change mid-run");
});

test("eventsSince returns structured events with increasing ids", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("Ev", { population: 40, width: 40, height: 40 });
  experiment.step(24 * 3);
  const events = experiment.eventsSince(-1);
  assert.ok(Array.isArray(events));
  for (const e of events) {
    assert.ok(
      [
        "birth",
        "death",
        "partnership",
        "interaction",
        "sick",
        "recovered",
        "resource_discovered",
        "resource_gathered",
        "resource_depleted",
        "agent_migrated",
        "trade_completed",
        "settlement_detected",
        "settlement_dissolved",
        "group_formed",
        "group_dissolved",
        "group_split",
        "group_merged",
        "group_member_joined",
        "group_member_left",
        "governance_decision",
        "territory_expanded",
        "territory_lost",
        "conflict_started",
        "conflict_escalated",
        "conflict_casualty",
        "conflict_resolved",
        "diplomacy_change",
        "knowledge_discovered",
        "knowledge_taught",
        "knowledge_lost",
        "technology_developed",
        "technology_lost",
        "language_formed",
        "language_diverged",
        "season_changed",
        "climate_changed",
        "disease_started",
        "disease_spread",
        "disease_outbreak",
        "disease_recovered",
        "flood_started",
        "drought_started",
        "wildfire_started",
        "storm_started",
        "earthquake_started",
        "disaster_ended",
        "food_shortage",
        "polity_formed",
        "polity_expanded",
        "polity_fragmented",
        "polity_collapsed",
        "civilization_founded",
        "civilization_expanded",
        "civilization_fragmented",
        "civilization_collapsed",
        "war_started",
        "war_casualty",
        "war_battle",
        "war_ended",
        "infrastructure_built",
        "city_classified",
        "culture_founded",
        "culture_diverged",
        "belief_formed",
        "school_founded",
        "law_enacted",
        "crime_committed",
        "crime_detected",
        "inheritance_transferred",
        "dynasty_founded",
        "class_change",
        "market_price_change",
        "currency_minted",
        "loan_granted",
        "loan_repaid",
        "loan_defaulted",
        "tax_collected",
        "public_spending",
        "industry_produced",
        "science_finding",
        "technology_researched",
        "technology_lost_research",
      ].includes(e.type),
    );
    assert.ok(typeof e.id === "number");
    assert.ok(typeof e.day === "number");
  }
  // cursor works: asking again after the last id yields nothing new
  const lastId = events.reduce((m, e) => Math.max(m, e.id), -1);
  assert.equal(experiment.eventsSince(lastId).length, 0);
});

test("foodSince returns food changes and advances the sequence", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("Food", { population: 20, width: 30, height: 30 });
  const first = experiment.foodSince(0);
  experiment.start();
  for (let i = 0; i < 10; i++) experiment.advance(24);
  const second = experiment.foodSince(first.foodSeq);
  assert.ok(second.foodSeq >= first.foodSeq);
  for (const entry of second.entries) {
    assert.ok(entry.seq > first.foodSeq);
    assert.ok(Array.isArray(entry.changes));
    for (const change of entry.changes) assert.equal(change.length, 3);
  }
});

test("agent detail and results are served from the experiment", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("View", { population: 10 });
  experiment.step(24);
  const detail = experiment.agentDetail(0);
  assert.ok(detail);
  const result = experiment.results();
  assert.equal(result.initialPopulation, 10);
  assert.ok(result.durationDays > 0);
});

test("randomSeed returns an integer in range", () => {
  const seeds = new Set<number>();
  for (let i = 0; i < 50; i++) {
    const s = randomSeed();
    assert.ok(Number.isInteger(s) && s >= 0 && s < 0x100000000);
    seeds.add(s);
  }
  assert.ok(seeds.size > 1, "should vary");
});

test("info exposes the current position and speed", () => {
  const registry = new ExperimentRegistry();
  const { experiment } = registry.create("Info", { population: 5 });
  experiment.setSpeed(20);
  const info = experiment.info();
  assert.equal(info.speed, 20);
  assert.equal(info.day, 0);
  assert.equal(info.initialPopulation, 5);
});

test("a failed config can never build a broken experiment", () => {
  const registry = new ExperimentRegistry();
  assert.throws(() => registry.create("Broken", { population: -1 }));
});
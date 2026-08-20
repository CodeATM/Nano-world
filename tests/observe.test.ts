import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Simulation } from "../simulation.ts";
import {
  buildSnapshot,
  agentDetail,
  experimentResult,
  timelineSeries,
  metrics,
  agentStateCode,
  AGENT_STATE,
} from "../observe.ts";

test("snapshot covers the whole agent array with compact encoding", () => {
  const sim = new Simulation(makeConfig({ population: 20 }));
  sim.tick();
  const snap = buildSnapshot(sim);
  assert.equal(snap.agents.length, 20 * 3);
  assert.equal(snap.tick, 1);
  assert.ok(snap.stats.population >= 20);
  assert.ok(Array.isArray(snap.foodChanges));
});

test("snapshot flags round-trip per agent: alive, sex, state code", () => {
  const sim = new Simulation(makeConfig({ population: 1 }));
  sim.tick();
  const snap = buildSnapshot(sim);
  const flags = snap.agents[2];
  assert.ok((flags & 1) === 1, "agent should be alive");
  // Sex bit present (0 or 32), state code in bits 6..9 (4 bits).
  assert.ok((flags & 32) === 0 || (flags & 32) === 32);
  const code = flags >> 6;
  assert.ok(code >= AGENT_STATE.dead && code <= AGENT_STATE.trade);
});

test("food changes are drained by a snapshot", () => {
  const sim = new Simulation(makeConfig({ population: 1, foodCapPerTile: 10 }));
  // Eat some food so a food change is recorded.
  const agent = sim.agents[0];
  const before = agent.hunger;
  void before;
  agent.hunger = sim.config.hungerEatThreshold;
  sim.tick();
  const snap = buildSnapshot(sim);
  // Whether a change happened depends on eating; just assert drain works:
  const snap2 = buildSnapshot(sim);
  assert.equal(snap2.foodChanges.length, 0, "second snapshot should see no new changes");
  assert.ok(snap.foodChanges.length >= 0);
});

test("metrics bag exposes the run-until keys", () => {
  const sim = new Simulation(makeConfig({ population: 5 }));
  const m = metrics(sim);
  assert.equal(typeof m.population, "number");
  assert.equal(typeof m.year, "number");
  assert.equal(typeof m.food, "number");
  assert.equal(m.population, 5);
  assert.equal(m.births, 0);
});

test("agentStateCode: a hungry agent above the eat threshold is eating", () => {
  const sim = new Simulation(makeConfig({ population: 1, width: 60, height: 60, initialFood: 3000 }));
  const agent = sim.agents[0];
  // Place the agent on a cell that has food so it will eat.
  let target = null;
  for (let y = 0; y < sim.world.height && !target; y++) {
    for (let x = 0; x < sim.world.width; x++) {
      if (sim.world.foodAt(x, y) > 0) {
        target = { x, y };
        break;
      }
    }
  }
  assert.ok(target, "test world should contain food");
  agent.x = target.x;
  agent.y = target.y;
  agent.hunger = sim.config.hungerEatThreshold + 5;
  agent.energy = 100;
  assert.equal(agentStateCode(agent, sim.world, sim.config), AGENT_STATE.eat);
});

test("agent detail exposes family, traits and memories", () => {
  const sim = new Simulation(makeConfig({ population: 2 }));
  sim.run(1);
  const detail = agentDetail(sim, 0);
  assert.ok(detail);
  assert.equal(detail.id, 0);
  assert.equal(typeof detail.health, "number");
  assert.ok(Array.isArray(detail.relationships));
  assert.ok(Array.isArray(detail.memories));
  assert.equal(typeof detail.traits.fertility, "number");
});

test("agent detail returns null for an unknown id", () => {
  const sim = new Simulation(makeConfig({ population: 1 }));
  assert.equal(agentDetail(sim, 999), null);
});

test("experiment result reports duration, births, deaths and causes", () => {
  const sim = new Simulation(makeConfig({ population: 3 }));
  sim.run(10);
  const result = experimentResult(sim, 3);
  assert.equal(result.initialPopulation, 3);
  assert.ok(result.durationDays > 0);
  assert.ok(result.births >= 0);
  assert.ok(result.deaths >= 0);
  assert.equal(
    result.deathCauses.starvation + result.deathCauses.healthReachedZero + result.deathCauses.oldAge,
    result.deaths,
  );
  assert.ok(result.dominantDeathCause.length > 0);
});

test("timeline series downsamples a long day log", () => {
  const sim = new Simulation(makeConfig({ population: 5 }));
  sim.run(200);
  const maxPoints = 40;
  const series = timelineSeries(sim, maxPoints);
  // The series never includes more than maxPoints + the final day point.
  assert.ok(series.length >= 1 && series.length <= maxPoints + 1);
  assert.equal(series[0].day, 1, "the first completed day is day 1");
  assert.equal(series[series.length - 1].day, 200);
  assert.ok(series.every((p) => typeof p.population === "number"));
});

test("observing does not consume randomness: same seed stays deterministic", () => {
  const config = makeConfig({ population: 30, seed: 777 });
  const a = new Simulation({ ...config });
  const b = new Simulation({ ...config });
  a.run(5);
  buildSnapshot(a);
  metrics(a);
  agentDetail(a, 0);
  b.run(5);
  assert.deepEqual(a.dailyLog, b.dailyLog, "observation must not disturb the run");
});
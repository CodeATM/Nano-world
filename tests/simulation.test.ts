import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Simulation } from "../simulation.ts";
import { render } from "../view.ts";

test("initial state: population, food, time at zero", () => {
  const config = makeConfig({ population: 100, initialFood: 400 });
  const sim = new Simulation(config);
  assert.equal(sim.agents.length, 100);
  assert.equal(sim.agents.filter((a) => a.alive).length, 100);
  assert.equal(sim.world.totalFood(), 400);
  assert.equal(sim.totalTicks, 0);
  assert.equal(sim.day, 0);
});

test("a tick advances simulation time", () => {
  const config = makeConfig();
  const sim = new Simulation(config);
  sim.tick();
  assert.equal(sim.totalTicks, 1);
});

test("a full day completes one day and records a summary", () => {
  const config = makeConfig();
  const sim = new Simulation(config);
  for (let t = 0; t < config.ticksPerDay; t++) sim.tick();
  assert.equal(sim.day, 1);
  assert.equal(sim.dailyLog.length, 1);
});

test("a year advances the year counter", () => {
  const config = makeConfig();
  const sim = new Simulation(config);
  sim.run(365);
  assert.equal(sim.day, 365);
  assert.equal(sim.year, 1);
  assert.equal(sim.dailyLog.length, 365);
});

test("run(days) simulates whole days at once", () => {
  const config = makeConfig();
  const sim = new Simulation(config);
  sim.run(10);
  assert.equal(sim.day, 10);
});

test("population starves when there is no food and no regrowth", () => {
  const config = makeConfig({
    population: 50,
    initialFood: 0,
    foodRegrowthPerDay: 0,
    reproductionProbabilityPerDay: 0, // pure famine: no births
    width: 10,
    height: 10,
  });
  const sim = new Simulation(config);
  sim.run(20);
  const living = sim.agents.filter((a) => a.alive).length;
  const dead = sim.agents.length - living;
  assert.ok(dead > 0, "people should starve without food");
  assert.equal(living + dead, 50);
  assert.equal(sim.world.totalFood(), 0);
});

test("deaths are logged as events", () => {
  const config = makeConfig({ population: 50, initialFood: 0, foodRegrowthPerDay: 0, width: 10, height: 10 });
  const sim = new Simulation(config);
  sim.run(20);
  assert.ok(sim.events.some((e) => e.includes("died")), "expected death events");
});

test("population counting in statistics", () => {
  const config = makeConfig({ population: 10, initialFood: 50 });
  const sim = new Simulation(config);
  sim.run(5);
  const row = sim.dailyLog.at(-1)!;
  assert.equal(row.population, sim.agents.length);
  assert.equal(row.living + row.dead, sim.agents.length);
  assert.equal(row.availableFood, sim.world.totalFood());
  assert.ok(row.living > 0);
});

test("same seed + same config reproduces identical simulation", () => {
  const a = new Simulation(makeConfig({ seed: 42, population: 50 }));
  const b = new Simulation(makeConfig({ seed: 42, population: 50 }));
  a.run(30);
  b.run(30);
  assert.deepEqual(a.dailyLog, b.dailyLog);
  assert.deepEqual(a.events, b.events);
  for (let i = 0; i < a.agents.length; i++) {
    assert.equal(a.agents[i].x, b.agents[i].x);
    assert.equal(a.agents[i].y, b.agents[i].y);
    assert.equal(a.agents[i].alive, b.agents[i].alive);
  }
});

test("different seed produces different results", () => {
  const a = new Simulation(makeConfig({ seed: 42, population: 50 }));
  const b = new Simulation(makeConfig({ seed: 43, population: 50 }));
  a.run(30);
  b.run(30);
  assert.notDeepEqual(a.dailyLog, b.dailyLog);
});

test("visualizer renders one line per world row", () => {
  const config = makeConfig({ width: 20, height: 10, population: 5 });
  const sim = new Simulation(config);
  sim.run(3);
  const out = render(sim.world, sim.agents);
  const lines = out.split("\n");
  assert.equal(lines.length, config.height);
  assert.ok(lines.every((line) => line.length === config.width));
  assert.ok(out.length > 0);
});
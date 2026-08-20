import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import type { Config } from "../config.ts";
import { Agent } from "../agent.ts";
import { tick } from "../rules.ts";
import { seededRng } from "../rng.ts";
import { zeroTraits } from "../traits.ts";

/** A config with all stochastic noise switched off, for exact rate checks. */
const plain = makeConfig({
  hungerRatePerDay: 12,
  energyMoveCostPerDay: 20,
  energyRestGainPerDay: 60,
  sicknessProbabilityPerDay: 0,
  sicknessRecoveryProbabilityPerDay: 0,
  oldAgeStart: 1000,
});

/** An agent with zeroed traits so the exact rate math is not skewed. */
function newAgent() {
  const a = new Agent(0, 0, 0, plain, seededRng(1));
  a.traits = zeroTraits();
  return a;
}

/** Creates an agent from a custom config with zeroed traits. */
function agentFor(cfg: Config) {
  const a = new Agent(0, 0, 0, cfg, seededRng(1));
  a.traits = zeroTraits();
  return a;
}

test("hunger rises at its per-day rate", () => {
  const agent = newAgent();
  agent.hunger = 0;
  agent.energy = 100;
  agent.resting = true;
  for (let t = 0; t < plain.ticksPerDay; t++) tick(agent, plain, seededRng(100 + t));
  assert.ok(Math.abs(agent.hunger - 12) < 1e-9, `hunger=${agent.hunger}`);
});

test("energy falls while moving and rises while resting", () => {
  const mover = newAgent();
  mover.hunger = 0;
  mover.energy = 100;
  mover.resting = false;
  for (let t = 0; t < plain.ticksPerDay; t++) tick(mover, plain, seededRng(100 + t));
  assert.ok(Math.abs(mover.energy - (100 - 20)) < 1e-9, `energy=${mover.energy}`);

  const rester = newAgent();
  rester.hunger = 0;
  rester.energy = 10;
  rester.resting = true;
  for (let t = 0; t < plain.ticksPerDay; t++) tick(rester, plain, seededRng(100 + t));
  assert.ok(Math.abs(rester.energy - (10 + 60)) < 1e-9, `energy=${rester.energy}`);
});

test("health drops during severe hunger", () => {
  const agent = newAgent();
  agent.hunger = 100;
  agent.energy = 100;
  agent.health = 100;
  agent.resting = true;
  for (let t = 0; t < plain.ticksPerDay; t++) tick(agent, plain, seededRng(100 + t));
  assert.ok(Math.abs(agent.health - (100 - 6)) < 1e-9, `health=${agent.health}`);
});

test("health drops during exhaustion", () => {
  const agent = newAgent();
  agent.hunger = 0;
  agent.energy = 0;
  agent.health = 100;
  agent.resting = false; // exhausted but still "moving" keeps energy pinned at 0
  for (let t = 0; t < plain.ticksPerDay; t++) tick(agent, plain, seededRng(100 + t));
  assert.ok(Math.abs(agent.health - (100 - 4)) < 1e-9, `health=${agent.health}`);
});

test("a sick person loses health and can recover", () => {
  const sickCfg = makeConfig({
    hungerRatePerDay: 0,
    energyMoveCostPerDay: 0,
    sicknessProbabilityPerDay: 0,
    sicknessHealthLossPerDay: 12,
    sicknessRecoveryProbabilityPerDay: 100, // guaranteed recovery
  });
  const agent = agentFor(sickCfg);
  agent.health = 100;
  agent.sick = true;
  agent.hunger = 0;
  agent.energy = 100;
  agent.resting = true;
  tick(agent, sickCfg, seededRng(1)); // first tick: loses health, recovers
  assert.ok(agent.health < 100);
  assert.equal(agent.sick, false);
});

test("a healthy person can become sick", () => {
  const cfg = makeConfig({
    hungerRatePerDay: 0,
    energyMoveCostPerDay: 0,
    sicknessProbabilityPerDay: 100, // guaranteed on the first tick
  });
  const agent = agentFor(cfg);
  agent.hunger = 0;
  agent.energy = 100;
  agent.resting = true;
  tick(agent, cfg, seededRng(1));
  assert.equal(agent.sick, true);
});

test("aging: a full year advances age by roughly one year", () => {
  const agingCfg = makeConfig({
    hungerRatePerDay: 0,
    energyMoveCostPerDay: 0,
    sicknessProbabilityPerDay: 0,
    oldAgeStart: 1000,
  });
  const agent = agentFor(agingCfg);
  agent.age = 20;
  agent.hunger = 0;
  agent.energy = 100;
  agent.resting = true;
  const yearInTicks = agingCfg.ticksPerDay * agingCfg.daysPerYear;
  for (let t = 0; t < yearInTicks; t++) tick(agent, agingCfg, seededRng(100 + t));
  assert.ok(Math.abs(agent.age - 21) < 0.01, `age=${agent.age}`);
});

test("health recovers when the body is coping (not hungry, rested, not sick)", () => {
  const cfg = makeConfig({
    hungerRatePerDay: 0,
    energyMoveCostPerDay: 0,
    sicknessProbabilityPerDay: 0,
    healthRegenerationPerDay: 10,
    oldAgeStart: 1000,
  });
  const agent = agentFor(cfg);
  agent.health = 50;
  agent.hunger = 0;
  agent.energy = 100;
  agent.resting = true;
  for (let t = 0; t < cfg.ticksPerDay; t++) tick(agent, cfg, seededRng(100 + t));
  assert.ok(Math.abs(agent.health - 60) < 1e-9, `health=${agent.health}`);
});

test("health does NOT recover while sick", () => {
  const cfg = makeConfig({
    hungerRatePerDay: 0,
    energyMoveCostPerDay: 0,
    sicknessProbabilityPerDay: 0,
    sicknessRecoveryProbabilityPerDay: 0,
    sicknessHealthLossPerDay: 0,
    healthRegenerationPerDay: 10,
    oldAgeStart: 1000,
  });
  const agent = agentFor(cfg);
  agent.health = 50;
  agent.sick = true;
  agent.hunger = 0;
  agent.energy = 100;
  agent.resting = true;
  for (let t = 0; t < cfg.ticksPerDay; t++) tick(agent, cfg, seededRng(100 + t));
  assert.ok(Math.abs(agent.health - 50) < 1e-9, "being sick blocks regeneration");
});

test("death by reaching zero health", () => {
  const agent = newAgent();
  agent.hunger = 0;
  agent.energy = 100;
  agent.health = -5;
  agent.resting = true;
  const cause = tick(agent, plain, seededRng(1));
  assert.equal(cause, "health reached zero");
  assert.equal(agent.alive, false);
});

test("death by starvation at max hunger", () => {
  const cfg = makeConfig({ hungerRatePerDay: 0 });
  const agent = agentFor(cfg);
  agent.hunger = 100; // == hungerMax
  agent.energy = 100;
  agent.health = 100;
  agent.resting = true;
  const cause = tick(agent, cfg, seededRng(1));
  assert.equal(cause, "starvation");
  assert.equal(agent.alive, false);
});

test("death by old age when the risk is extreme", () => {
  const cfg = makeConfig({
    hungerRatePerDay: 0,
    energyMoveCostPerDay: 0,
    sicknessProbabilityPerDay: 0,
    oldAgeStart: 0,
    oldAgeRiskPerYear: 1000,
  });
  const agent = agentFor(cfg);
  agent.age = 20;
  agent.hunger = 0;
  agent.energy = 100;
  agent.health = 100;
  agent.resting = true;
  const cause = tick(agent, cfg, seededRng(1));
  assert.equal(cause, "old age");
  assert.equal(agent.alive, false);
});

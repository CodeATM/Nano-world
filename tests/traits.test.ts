import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Agent } from "../agent.ts";
import { zeroTraits, inheritTraits, TRAIT_KEYS } from "../traits.ts";
import { tick } from "../rules.ts";
import { seededRng } from "../rng.ts";

const cfg = makeConfig({});

test("every agent is born with traits within the allowed range", () => {
  const a = new Agent(0, 0, 0, cfg, seededRng(1));
  for (const key of TRAIT_KEYS) {
    assert.equal(typeof a.traits[key], "number");
    assert.ok(a.traits[key] >= cfg.traitMin && a.traits[key] <= cfg.traitMax, `${key}=${a.traits[key]}`);
  }
});

test("inheritance is the average of the parents when mutation is off", () => {
  const noMut = makeConfig({ traitMutationChance: 0 });
  const pa = zeroTraits();
  const pb = zeroTraits();
  pa.health = 0.3;
  pa.hungerResistance = -0.1;
  pa.movement = 0.2;
  pa.fertility = 0.1;
  pb.health = 0.1;
  pb.hungerResistance = 0.1;
  pb.movement = -0.2;
  pb.energy = 0.4;
  pb.fertility = -0.1;

  const child = inheritTraits(pa, pb, noMut, seededRng(1));
  assert.equal(child.health, 0.2);
  assert.equal(child.hungerResistance, 0);
  assert.equal(child.movement, 0);
  assert.equal(child.energy, 0.2);
  assert.equal(child.fertility, 0);
});

test("inheritance is deterministic for a given seed", () => {
  const pa = zeroTraits();
  const pb = zeroTraits();
  pa.movement = 0.5;
  pb.movement = -0.5;
  const c1 = inheritTraits(pa, pb, cfg, seededRng(123));
  const c2 = inheritTraits(pa, pb, cfg, seededRng(123));
  assert.deepEqual(c1, c2);
});

test("extreme parent values are clamped to the trait limits", () => {
  const pa = zeroTraits();
  const pb = zeroTraits();
  pa.health = 10;
  pa.hungerResistance = -10;
  const child = inheritTraits(pa, pb, cfg, seededRng(1));
  assert.equal(child.health, cfg.traitMax);
  assert.equal(child.hungerResistance, cfg.traitMin);
});

test("hunger resistance slows down hunger gain", () => {
  const base = makeConfig({
    hungerRatePerDay: 12,
    energyMoveCostPerDay: 0,
    energyRestGainPerDay: 0,
    sicknessProbabilityPerDay: 0,
    oldAgeStart: 1000,
  });
  const resistant = new Agent(0, 0, 0, base, seededRng(1));
  const normal = new Agent(1, 0, 0, base, seededRng(2));
  resistant.traits = zeroTraits();
  normal.traits = zeroTraits();
  resistant.traits.hungerResistance = 0.5;

  resistant.hunger = 0;
  normal.hunger = 0;
  resistant.energy = 100;
  normal.energy = 100;
  resistant.resting = true;
  normal.resting = true;

  for (let t = 0; t < base.ticksPerDay; t++) {
    tick(resistant, base, seededRng(100 + t));
    tick(normal, base, seededRng(100 + t));
  }
  assert.ok(Math.abs(resistant.hunger - 6) < 1e-9, `resistant hunger=${resistant.hunger}`);
  assert.ok(Math.abs(normal.hunger - 12) < 1e-9, `normal hunger=${normal.hunger}`);
});

test("movement trait reduces the energy cost of moving", () => {
  const base = makeConfig({
    hungerRatePerDay: 0,
    energyMoveCostPerDay: 20,
    sicknessProbabilityPerDay: 0,
    oldAgeStart: 1000,
  });
  const fast = new Agent(0, 0, 0, base, seededRng(1));
  const slow = new Agent(1, 0, 0, base, seededRng(2));
  fast.traits = zeroTraits();
  slow.traits = zeroTraits();
  fast.traits.movement = 0.5;

  fast.energy = 100;
  slow.energy = 100;
  fast.hunger = 0;
  slow.hunger = 0;
  fast.resting = false;
  slow.resting = false;

  for (let t = 0; t < base.ticksPerDay; t++) {
    tick(fast, base, seededRng(100 + t));
    tick(slow, base, seededRng(100 + t));
  }
  assert.ok(Math.abs(fast.energy - 90) < 1e-9, `fast energy=${fast.energy}`);
  assert.ok(Math.abs(slow.energy - 80) < 1e-9, `slow energy=${slow.energy}`);
});

test("health trait softens severe-hunger damage", () => {
  const base = makeConfig({
    hungerRatePerDay: 12,
    energyMoveCostPerDay: 0,
    energyRestGainPerDay: 0,
    sicknessProbabilityPerDay: 0,
    healthSevereHungerLossPerDay: 6,
    oldAgeStart: 1000,
  });
  const tough = new Agent(0, 0, 0, base, seededRng(1));
  const frail = new Agent(1, 0, 0, base, seededRng(2));
  tough.traits = zeroTraits();
  frail.traits = zeroTraits();
  tough.traits.health = 0.5;

  tough.hunger = 100;
  frail.hunger = 100;
  tough.energy = 100;
  frail.energy = 100;
  tough.health = 100;
  frail.health = 100;
  tough.resting = true;
  frail.resting = true;

  for (let t = 0; t < base.ticksPerDay; t++) {
    tick(tough, base, seededRng(100 + t));
    tick(frail, base, seededRng(100 + t));
  }
  assert.ok(Math.abs(tough.health - 97) < 1e-9, `tough health=${tough.health}`);
  assert.ok(Math.abs(frail.health - 94) < 1e-9, `frail health=${frail.health}`);
});
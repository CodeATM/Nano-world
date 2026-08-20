import { test } from "node:test";
import assert from "node:assert/strict";
import { validateConfig, validateRuntimeOverrides, normalizeConfig } from "../validation.ts";
import { makeConfig } from "../config.ts";
import { Simulation } from "../simulation.ts";
import { DEFAULT_CONFIG } from "../config.ts";

test("the default config is valid", () => {
  const result = validateConfig(normalizeConfig(makeConfig()));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
});

test("out-of-range values are rejected", () => {
  const bad = normalizeConfig(makeConfig({ population: 0 }));
  const result = validateConfig(bad);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.key === "population"));
});

test("a negative seed is rejected", () => {
  const result = validateConfig(normalizeConfig({ seed: -5 }));
  assert.equal(result.ok, false);
});

test("unknown keys are flagged", () => {
  const result = validateConfig({ ...normalizeConfig({}), totallyMadeUp: 1 });
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.key === "totallyMadeUp"));
});

test("reproduction age must sit between adult and elder age", () => {
  const result = validateConfig(normalizeConfig({ adultAge: 14, elderAge: 50, reproductionAge: 60 }));
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => e.key === "reproductionAge"));
});

test("runtime overrides only accept runtime keys", () => {
  const ok = validateRuntimeOverrides({ foodRegrowthPerDay: 0.1 });
  assert.equal(ok.ok, true);
  const bad = validateRuntimeOverrides({ population: 500 });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.key === "population"));
});

test("normalized config always includes every schema key", () => {
  const cfg = normalizeConfig({});
  for (const key of ["width", "height", "population", "seed", "initialFood", "foodRegrowthPerDay"]) {
    assert.ok(key in cfg, `${key} missing`);
  }
});

test("a validated normalized config builds a working simulation", () => {
  const clean = normalizeConfig({ population: 10, width: 30, height: 30 });
  const result = validateConfig(clean);
  assert.equal(result.ok, true);
  const sim = new Simulation(makeConfig(clean as never));
  sim.run(1);
  assert.ok(sim.agents.length >= 10);
});

test("schema defaults match the engine defaults", () => {
  const cfg = normalizeConfig({});
  for (const key of ["foodRegrowthPerDay", "interactionProbabilityPerDay", "relationshipDecayRate"]) {
    assert.equal(cfg[key], DEFAULT_CONFIG[key as keyof typeof DEFAULT_CONFIG]);
  }
});
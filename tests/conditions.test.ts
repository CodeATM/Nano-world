import { test } from "node:test";
import assert from "node:assert/strict";
import {
  evaluateConditions,
  isEmpty,
  presetConditions,
  CONDITION_METRICS,
} from "../conditions.ts";
import type { RunConditionSpec } from "../conditions.ts";

test("an empty or null spec never triggers", () => {
  assert.equal(isEmpty(null), true);
  assert.equal(isEmpty({ operator: "and", conditions: [] }), true);
  assert.equal(evaluateConditions(null, { population: 0 } as never), false);
});

test("and-spec requires every condition to hold", () => {
  const spec: RunConditionSpec = {
    operator: "and",
    conditions: [
      { metric: "population", op: "<=", value: 10 },
      { metric: "year", op: ">=", value: 3 },
    ],
  };
  const metrics = { population: 8, year: 5 } as never;
  assert.equal(evaluateConditions(spec, metrics), true);
  assert.equal(evaluateConditions(spec, { population: 20, year: 5 } as never), false);
  assert.equal(evaluateConditions(spec, { population: 8, year: 1 } as never), false);
});

test("or-spec triggers when any condition holds", () => {
  const spec: RunConditionSpec = {
    operator: "or",
    conditions: [
      { metric: "population", op: "<", value: 10 },
      { metric: "births", op: ">=", value: 100 },
    ],
  };
  assert.equal(evaluateConditions(spec, { population: 5, births: 0 } as never), true);
  assert.equal(evaluateConditions(spec, { population: 50, births: 200 } as never), true);
  assert.equal(evaluateConditions(spec, { population: 50, births: 20 } as never), false);
});

test("comparison operators behave as expected", () => {
  const make = (op: RunConditionSpec["conditions"][number]["op"]) =>
    ({ operator: "and", conditions: [{ metric: "food", op, value: 100 }] }) as RunConditionSpec;
  const m = { food: 100 } as never;
  assert.equal(evaluateConditions(make("<="), m), true);
  assert.equal(evaluateConditions(make(">="), m), true);
  assert.equal(evaluateConditions(make("=="), m), true);
  assert.equal(evaluateConditions(make("!="), m), false);
  assert.equal(evaluateConditions(make("<"), m), false);
  assert.equal(evaluateConditions(make(">"), m), false);
});

test("presets produce working specs", () => {
  assert.equal(evaluateConditions(presetConditions("allDead"), { population: 0 } as never), true);
  assert.equal(evaluateConditions(presetConditions("allDead"), { population: 1 } as never), false);
  assert.equal(evaluateConditions(presetConditions("populationBelow"), { population: 9 } as never), true);
  assert.equal(evaluateConditions(presetConditions("yearReached"), { year: 100 } as never), true);
  assert.equal(evaluateConditions(presetConditions("yearReached"), { year: 99 } as never), false);
});

test("condition metrics are exposed for the UI", () => {
  assert.ok(CONDITION_METRICS.length >= 10);
  const keys = new Set(CONDITION_METRICS.map((m) => m.key));
  const required = ["population", "year", "generations", "food"] as const;
  for (const k of required) assert.ok(keys.has(k));
});
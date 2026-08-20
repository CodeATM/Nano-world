/**
 * conditions.ts — "Run until ..." conditions.
 *
 * A small, declarative condition language for automatic experiment
 * stopping. No query-language parsing: conditions are plain data
 * ({metric, op, value}) combined with AND/OR. Evaluation is a pure
 * function over the metric bag produced by observe.metrics().
 */

import type { Metrics } from "./observe.ts";

export type MetricKey =
  | "population"
  | "populationTotal"
  | "year"
  | "day"
  | "births"
  | "deaths"
  | "generations"
  | "food"
  | "sick"
  | "children"
  | "adults"
  | "elders"
  | "partners"
  | "families"
  | "wood"
  | "stone"
  | "trades"
  | "migrations"
  | "settlements"
  | "groups"
  | "conflicts"
  | "languages"
  | "knowledge"
  | "technologies"
  | "infected"
  | "disasters";

export type Op = "<" | "<=" | ">" | ">=" | "==" | "!=";

export interface RunCondition {
  metric: MetricKey;
  op: Op;
  value: number;
}

export interface RunConditionSpec {
  operator: "and" | "or";
  conditions: RunCondition[];
}

/** The metrics a user may stop on, in a form the UI can render. */
export const CONDITION_METRICS: { key: MetricKey; label: string }[] = [
  { key: "population", label: "Living population" },
  { key: "populationTotal", label: "Total population (incl. dead)" },
  { key: "year", label: "Year" },
  { key: "day", label: "Day" },
  { key: "births", label: "Total births" },
  { key: "deaths", label: "Total deaths" },
  { key: "generations", label: "Generations" },
  { key: "food", label: "Available food" },
  { key: "sick", label: "Sick people" },
  { key: "children", label: "Children" },
  { key: "adults", label: "Adults" },
  { key: "elders", label: "Elders" },
  { key: "partners", label: "Partners" },
  { key: "families", label: "Families" },
  { key: "wood", label: "Wood remaining" },
  { key: "stone", label: "Stone remaining" },
  { key: "trades", label: "Trades completed" },
  { key: "migrations", label: "Migrations" },
  { key: "settlements", label: "Active settlements" },
  { key: "groups", label: "Active groups" },
  { key: "conflicts", label: "Active conflicts" },
  { key: "languages", label: "Languages formed" },
  { key: "knowledge", label: "Knowledge held" },
  { key: "technologies", label: "Technologies held" },
  { key: "infected", label: "Disease cases" },
  { key: "disasters", label: "Active disasters" },
];

/** Convenience presets for common "run until" goals. */
export function presetConditions(kind: "allDead" | "populationBelow" | "yearReached"): RunConditionSpec {
  switch (kind) {
    case "allDead":
      return { operator: "and", conditions: [{ metric: "population", op: "<=", value: 0 }] };
    case "populationBelow":
      return { operator: "and", conditions: [{ metric: "population", op: "<", value: 10 }] };
    case "yearReached":
      return { operator: "and", conditions: [{ metric: "year", op: ">=", value: 100 }] };
  }
}

/** Whether the spec is empty (no conditions = never auto-stops). */
export function isEmpty(spec: RunConditionSpec | null): boolean {
  return !spec || spec.conditions.length === 0;
}

/** Evaluates one comparison against the metric bag. */
function evaluateOne(c: RunCondition, metrics: Metrics): boolean {
  const actual = metrics[c.metric] ?? Number.NaN;
  switch (c.op) {
    case "<": return actual < c.value;
    case "<=": return actual <= c.value;
    case ">": return actual > c.value;
    case ">=": return actual >= c.value;
    case "==": return actual === c.value;
    case "!=": return actual !== c.value;
    default: return false;
  }
}

/** Evaluates a whole spec. Empty specs never trigger. */
export function evaluateConditions(
  spec: RunConditionSpec | null,
  metrics: Metrics,
): boolean {
  if (isEmpty(spec)) return false;
  if (spec!.operator === "and") {
    return spec!.conditions.every((c) => evaluateOne(c, metrics));
  }
  return spec!.conditions.some((c) => evaluateOne(c, metrics));
}
/**
 * validation.ts — Validation for experiment configuration.
 *
 * The UI may submit anything; the server is the last line of defence before
 * a config reaches the engine. This module checks types, numeric bounds and
 * internal consistency (e.g. reproduction age must fall between adult age
 * and elder age).
 */

import { RUNTIME_CONFIG_KEYS } from "./config.ts";
import { DEFAULT_CONFIG } from "./config.ts";
import { CONFIG_SCHEMA } from "./config-schema.ts";

export interface ValidationError {
  key: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  errors: ValidationError[];
}

/** Fixed numeric bounds for config keys not driven by the form schema. */
const EXTRA_BOUNDS: Record<string, { min: number; max: number }> = {
  daysPerYear: { min: 1, max: 5000 },
  ticksPerDay: { min: 1, max: 1000 },
  eventLogLimit: { min: 0, max: 100000 },
};

const IN_BETWEEN_KEYS: { key: string; between: [string, string]; label: string }[] = [
  { key: "reproductionAge", between: ["adultAge", "elderAge"], label: "Minimum reproduction age" },
];

// Keys that must simply be >= another key (old age can start after elder age).
const LOWER_BOUND_KEYS: { key: string; atLeast: string; label: string }[] = [
  { key: "oldAgeStart", atLeast: "adultAge", label: "Old age start" },
];

/** True when a number looks finite and is within bounds. */
function inBounds(value: unknown, min: number, max: number): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

/** Validates a full config object against the schema and engine bounds. */
export function validateConfig(config: Record<string, unknown>): ValidationResult {
  const errors: ValidationError[] = [];
  // Every real engine key is valid; only genuinely unknown keys are flagged.
  const knownKeys = new Set<string>([
    ...Object.keys(DEFAULT_CONFIG),
    ...CONFIG_SCHEMA.fields.map((f) => f.key),
  ]);

  for (const field of CONFIG_SCHEMA.fields) {
    const value = config[field.key];
    if (field.type === "select") {
      if (value !== undefined && !(field.options ?? []).includes(value as string)) {
        errors.push({
          key: field.key,
          message: `${field.label} must be one of: ${(field.options ?? []).join(", ")}.`,
        });
      }
      continue;
    }
    const fieldMin = field.min / field.scale;
    const fieldMax = field.max / field.scale;
    if (!inBounds(value, fieldMin, fieldMax)) {
      errors.push({
        key: field.key,
        message: `${field.label} must be between ${fieldMin} and ${fieldMax}.`,
      });
    }
  }

  for (const [key, bounds] of Object.entries(EXTRA_BOUNDS)) {
    const value = config[key];
    if (!inBounds(value, bounds.min, bounds.max)) {
      errors.push({ key, message: `${key} must be between ${bounds.min} and ${bounds.max}.` });
    }
  }

  for (const rel of IN_BETWEEN_KEYS) {
    const lo = config[rel.between[0]];
    const hi = config[rel.between[1]];
    const value = config[rel.key];
    if (typeof lo === "number" && typeof hi === "number" && typeof value === "number") {
      if (value < lo || value > hi) {
        errors.push({
          key: rel.key,
          message: `${rel.label} must be between ${rel.between[0]} (${lo}) and ${rel.between[1]} (${hi}).`,
        });
      }
    }
  }

  for (const rel of LOWER_BOUND_KEYS) {
    const lo = config[rel.atLeast];
    const value = config[rel.key];
    if (typeof lo === "number" && typeof value === "number" && value < lo) {
      errors.push({
        key: rel.key,
        message: `${rel.label} must be at least ${rel.atLeast} (${lo}).`,
      });
    }
  }

  // Unknown keys are tolerated but flagged, so a typo from the UI can't
  // silently create a half-configured world.
  for (const key of Object.keys(config)) {
    if (!knownKeys.has(key)) {
      errors.push({ key, message: `Unknown config key "${key}".` });
    }
  }

  return { ok: errors.length === 0, errors };
}

/** Validates runtime overrides: only RUNTIME_CONFIG_KEYS, numbers in bounds. */
export function validateRuntimeOverrides(overrides: Record<string, unknown>): ValidationResult {
  const errors: ValidationError[] = [];
  const fieldByKey = new Map(CONFIG_SCHEMA.fields.map((f) => [f.key, f]));
  for (const [key, value] of Object.entries(overrides)) {
    if (!RUNTIME_CONFIG_KEYS.has(key as never)) {
      errors.push({ key, message: `"${key}" cannot be changed while running.` });
      continue;
    }
    const field = fieldByKey.get(key);
    if (field && field.type === "select") {
      if (!(field.options ?? []).includes(value as string)) {
        errors.push({ key, message: `"${key}" must be one of: ${(field.options ?? []).join(", ")}.` });
      }
      continue;
    }
    const min = field ? field.min / field.scale : 0;
    const max = field ? field.max / field.scale : 1000;
    if (!inBounds(value, min, max)) {
      errors.push({ key, message: `"${key}" must be between ${min} and ${max}.` });
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Normalises a submitted config: starts from the engine's real defaults so
 * every engine key is present (even ones the form doesn't expose, like
 * daysPerYear), then applies the submitted schema values.
 */
export function normalizeConfig(raw: unknown): Record<string, unknown> {
  const config: Record<string, unknown> = { ...DEFAULT_CONFIG };
  const submitted = (raw ?? {}) as Record<string, unknown>;
  for (const field of CONFIG_SCHEMA.fields) {
    const value = submitted[field.key];
    if (field.type === "select") {
      config[field.key] = typeof value === "string" ? value : field.default;
      continue;
    }
    config[field.key] =
      typeof value === "number" && Number.isFinite(value)
        ? value / field.scale
        : (field.default as number) / field.scale;
  }
  return config;
}
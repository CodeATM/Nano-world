/**
 * relationships.ts — Explicit relationships with a strength.
 *
 * A relationship is a directed entry on an agent: "I feel {type} toward
 * agent #N with strength S". Strength runs 0..100 and is changed by
 * interactions (up) and by time (decay).
 *
 * Family relationships (parent/child/sibling/partner) decay much more
 * slowly than casual ones (friend). A meaningful memory about the other
 * person slows decay even further — the smallest possible way for memory
 * to influence behavior.
 */

import type { Config } from "./config.ts";
import { hasMeaningfulMemory } from "./memory.ts";
import type { Agent } from "./agent.ts";

export type RelationshipType = "parent" | "child" | "sibling" | "partner" | "friend";

export interface Relationship {
  /** Id of the other agent. */
  agentId: number;
  type: RelationshipType;
  /** 0..100. */
  strength: number;
}

/** Finds this agent's relationship with another, if any. */
export function getRelationship(agent: Agent, otherId: number): Relationship | undefined {
  return agent.relationships.find((r) => r.agentId === otherId);
}

/** Current strength toward another agent (0 if no relationship). */
export function relationshipStrength(agent: Agent, otherId: number): number {
  return getRelationship(agent, otherId)?.strength ?? 0;
}

/** Creates or overwrites a relationship (used at birth, partnership, friendship). */
export function setRelationship(
  agent: Agent,
  otherId: number,
  type: RelationshipType,
  strength: number,
): void {
  const existing = getRelationship(agent, otherId);
  if (existing) {
    existing.type = type;
    existing.strength = clampStrength(strength);
  } else {
    agent.relationships.push({ agentId: otherId, type, strength: clampStrength(strength) });
  }
}

/** Adds a signed delta to a relationship's strength (clamped to 0..100). */
export function adjustRelationship(agent: Agent, otherId: number, delta: number): void {
  const rel = getRelationship(agent, otherId);
  if (!rel) return;
  rel.strength = clampStrength(rel.strength + delta);
}

/**
 * Applies one day of decay to every relationship. Family relationships are
 * stickier than friendships; a meaningful memory of the other person halves
 * the decay rate.
 */
export function decayRelationships(agent: Agent, config: Config): void {
  for (const rel of agent.relationships) {
    const family =
      rel.type === "parent" ||
      rel.type === "child" ||
      rel.type === "sibling" ||
      rel.type === "partner";
    let rate = family ? config.familyDecayRate : config.relationshipDecayRate;
    if (hasMeaningfulMemory(agent, rel.agentId, config)) rate *= 0.5;
    rel.strength = Math.max(0, rel.strength - rate);
  }
}

function clampStrength(value: number): number {
  return Math.max(0, Math.min(100, value));
}
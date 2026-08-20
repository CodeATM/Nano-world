/**
 * memory.ts — Simple structured memories.
 *
 * Not human memory: a person stores a bounded list of important, dated
 * facts. Each memory has a type, the day it happened, an importance score,
 * and (often) the id of the agent involved.
 *
 * Forgetting is deliberately crude: when the capacity is exceeded, the
 * lowest-importance memory is dropped (ties broken by age). Important
 * memories simply outlast unimportant ones.
 */

import type { Config } from "./config.ts";
import type { Agent } from "./agent.ts";

export interface Memory {
  type: string;
  /** The simulation day the memory was formed. */
  day: number;
  /** 0 = trivial, 100 = life-defining. Higher memories survive pruning. */
  importance: number;
  /** Id of the person this memory is about, if any. */
  relatedAgentId: number | null;
  description: string;
}

/** Adds a memory (with today's date) and enforces the capacity limit. */
export function remember(
  agent: Agent,
  memory: Omit<Memory, "day">,
  day: number,
  config: Config,
): void {
  agent.memories.push({ ...memory, day });
  prune(agent, config);
}

/**
 * Drops the lowest-importance memory while over capacity. Tie-break: the
 * oldest one is dropped first, so the order is deterministic.
 */
export function prune(agent: Agent, config: Config): void {
  while (agent.memories.length > config.memoryCapacity) {
    let drop = 0;
    for (let i = 1; i < agent.memories.length; i++) {
      if (agent.memories[i].importance < agent.memories[drop].importance) drop = i;
    }
    agent.memories.splice(drop, 1);
  }
}

/**
 * True if this agent holds a strong memory about another agent. Used to
 * make memory *affect behavior*: a meaningful shared memory slows the decay
 * of that relationship.
 */
export function hasMeaningfulMemory(agent: Agent, otherAgentId: number, config: Config): boolean {
  return agent.memories.some(
    (m) => m.relatedAgentId === otherAgentId && m.importance >= config.memoryEffectThreshold,
  );
}
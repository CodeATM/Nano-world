/**
 * trust.ts — Interpersonal trust (Phase 4).
 *
 * Trust is a second, slower-moving bond on top of relationships. A person
 * trusts someone more after successful cooperation, help or honest trade,
 * and trusts them less after betrayal, broken agreements, theft or
 * conflict. Trust is what makes future cooperation *safe* to attempt —
 * relationships say "I know you", trust says "I believe you will not hurt
 * me".
 *
 * It is stored per-agent (0..100) and decays slowly so it must be renewed.
 */

import type { Config } from "./config.ts";
import type { Agent } from "./agent.ts";

/** Current trust this agent holds toward another (0 if never interacted). */
export function trustStrength(agent: Agent, otherId: number): number {
  return agent.trust.get(otherId) ?? 0;
}

/** Adds a signed delta to stored trust, clamped to [0, 100]. */
export function adjustTrust(agent: Agent, otherId: number, delta: number): void {
  const current = trustStrength(agent, otherId);
  const next = Math.max(0, Math.min(100, current + delta));
  if (next <= 0) agent.trust.delete(otherId);
  else agent.trust.set(otherId, next);
}

/** Sets trust toward another agent to an explicit value. */
export function setTrust(agent: Agent, otherId: number, value: number): void {
  const clamped = Math.max(0, Math.min(100, value));
  if (clamped <= 0) agent.trust.delete(otherId);
  else agent.trust.set(otherId, clamped);
}

/** Applies one day of decay to every stored trust bond. */
export function decayTrust(agent: Agent, config: Config): void {
  for (const [otherId, value] of agent.trust) {
    const next = value - config.trustDecayPerDay;
    if (next <= 0) agent.trust.delete(otherId);
    else agent.trust.set(otherId, next);
  }
}

/** Average trust toward the members of a list of agents. */
export function averageTrustToward(agent: Agent, members: readonly number[]): number {
  if (members.length === 0) return 0;
  let sum = 0;
  for (const id of members) sum += trustStrength(agent, id);
  return sum / members.length;
}
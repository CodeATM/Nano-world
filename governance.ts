/**
 * governance.ts — Emergent influence, leadership and collective decisions (Phase 4).
 *
 * Nobody is told to lead. Influence emerges from what people have actually
 * done: their relationships, the trust others place in them, their age and
 * experience, the resources they command and their skill. The most
 * influential member of a group becomes its leader — not the oldest, not
 * the strongest.
 *
 * Groups make a few lightweight collective decisions (migrate together,
 * adopt a food-sharing norm, rally to defend). How a decision passes depends
 * on the group's governance model — consensus, majority, or pure influence —
 * which is itself just a configured rule, not a scripted government.
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import type { Group } from "./groups.ts";
import { relationshipStrength } from "./relationships.ts";
import { trustStrength, averageTrustToward } from "./trust.ts";
import { skillLevel, averageSkill } from "./skills.ts";
import { regionKeyOf, foodByRegion, regionCenter, maxOf } from "./regions.ts";
import { remember } from "./memory.ts";

/** Recomputes influence for every member of a group from real evidence. */
export function recomputeInfluence(sim: Simulation, group: Group): void {
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    member.influence = computeInfluence(member, group, sim);
  }
}

/** One person's influence: bonds, trust, experience, resources, skill. */
export function computeInfluence(agent: Agent, group: Group | null, sim: Simulation): number {
  let relSum = 0;
  let relCount = 0;
  for (const rel of agent.relationships) {
    const other = sim.agents[rel.agentId];
    if (other && other.alive) {
      relSum += rel.strength;
      relCount++;
    }
  }
  const relAvg = relCount === 0 ? 0 : relSum / relCount;
  const trustAvg = agent.trust.size === 0 ? 0 : averageTrustToward(agent, [...agent.trust.keys()]);
  const ageFactor = Math.min(1, agent.age / 50);
  const carried = agent.totalCarried();
  const resourceFactor = Math.min(1, carried / (sim.config.inventoryCapacityPerType * 3));
  const skillAvg = averageSkill(agent.skills) / 100;

  const influence =
    25 * (relAvg / 100) +
    20 * (trustAvg / 100) +
    15 * ageFactor +
    15 * resourceFactor +
    20 * skillAvg +
    Math.max(0, agent.leadershipScore) * 0.4;

  return Math.max(0, Math.min(100, influence));
}

/** Picks the group leader: the most influential living member. */
export function chooseLeader(sim: Simulation, group: Group): void {
  let best: Agent | null = null;
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    if (!best || member.influence > best.influence) best = member;
  }
  const previous = group.leaderId;
  group.leaderId = best ? best.id : null;
  if (best && best.id !== previous) {
    sim.logEvent(
      "governance_decision",
      `${best.describe()} became the leader of ${group.name}`,
      best.id,
      group.id,
    );
  }
}

/**
 * Runs one collective decision for a group, if any issue needs one.
 * The outcome follows the group's governance model.
 */
export function groupDecision(sim: Simulation, group: Group): void {
  if (group.memberIds.size < 2) return;

  const memberIds = [...group.memberIds];
  const starving = memberIds.some((id) => {
    const m = sim.agents[id];
    return m && m.alive && m.hunger >= sim.config.hungerSevere;
  });
  const hasSharingRule = group.rules.some((r) => r.condition === "member_starving");

  let issue: "migration" | "sharing" | "defense" | null = null;
  if (hasSharingRule === false && starving && sim.day >= group.sharingUntil) {
    issue = "sharing";
  } else if (group.conflictIds.some((cid) => {
    const c = sim.conflicts.find((x) => x.id === cid);
    return c && c.stage !== "resolved";
  })) {
    issue = "defense";
  } else if (group.cohesion >= 60) {
    const regionFood = regionFoodScore(sim, group);
    if (regionFood < 0.4) issue = "migration";
  }
  if (issue === null) return;

  const agreement = evaluateDecision(sim, group);
  const passes = agreement.passes;
  if (passes) {
    group.recentSuccesses++;
    const leader = group.leaderId != null ? sim.agents[group.leaderId] : null;
    if (leader) leader.leadershipScore += 2;
    applyDecision(sim, group, issue);
  } else {
    group.recentFailures++;
    group.cohesion = Math.max(0, group.cohesion - 1);
    const leader = group.leaderId != null ? sim.agents[group.leaderId] : null;
    if (leader) leader.leadershipScore -= 1;
    sim.logEvent(
      "governance_decision",
      `${group.name} could not agree on ${issue} (agreement ${Math.round(agreement.agreement * 100)}%)`,
      group.leaderId ?? undefined,
      group.id,
    );
  }
}

/** Votes with influence weights; the threshold depends on the governance model. */
export function evaluateDecision(
  sim: Simulation,
  group: Group,
): { passes: boolean; agreement: number } {
  let yesWeight = 0;
  let totalWeight = 0;
  const members = [...group.memberIds].map((id) => sim.agents[id]).filter((a) => a && a.alive);
  for (const member of members) {
    const weight = 1 + member.influence / 10;
    const lean = 0.5 + (group.cohesion - 50) / 100;
    const yes = sim.rng() < lean;
    if (yes) yesWeight += weight;
    totalWeight += weight;
  }
  const agreement = totalWeight === 0 ? 0 : yesWeight / totalWeight;
  let threshold = 0.5;
  if (group.governanceModel === "consensus") threshold = 0.9;
  else if (group.governanceModel === "influence") threshold = 0.55;
  return { passes: agreement >= threshold, agreement };
}

/** Applies the winning decision's real consequences. */
function applyDecision(sim: Simulation, group: Group, issue: "migration" | "sharing" | "defense"): void {
  const { config } = sim;
  if (issue === "sharing") {
    group.rules.push({ condition: "member_starving", action: "share_food", consequence: "trust_penalty" });
    group.sharingUntil = sim.day + 30;
    group.cohesion = Math.min(100, group.cohesion + 2);
    sim.logEvent(
      "governance_decision",
      `${group.name} agreed to share food with starving members`,
      group.leaderId ?? undefined,
      group.id,
    );
    return;
  }
  if (issue === "defense") {
    group.sharingUntil = sim.day + 10;
    for (const memberId of group.memberIds) {
      const member = sim.agents[memberId];
      if (member && member.alive) member.energy = Math.min(config.energyMax, member.energy + 5);
    }
    group.cohesion = Math.min(100, group.cohesion + 3);
    sim.logEvent(
      "governance_decision",
      `${group.name} agreed to defend its territory`,
      group.leaderId ?? undefined,
      group.id,
    );
    return;
  }
  // migration: pick the best vacant, food-rich region and leave together.
  const target = chooseGroupDestination(sim, group);
  if (target) {
    for (const memberId of group.memberIds) {
      const member = sim.agents[memberId];
      if (!member || !member.alive) continue;
      member.migrationTarget = {
        x: target.x + (sim.rng() - 0.5) * 6,
        y: target.y + (sim.rng() - 0.5) * 6,
      };
    }
    sim.logEvent(
      "governance_decision",
      `${group.name} decided to migrate toward (${target.x},${target.y})`,
      group.leaderId ?? undefined,
      group.id,
    );
  }
}

/** The best far region to move to: food-rich, not crowded, not the current one. */
function chooseGroupDestination(sim: Simulation, group: Group): { x: number; y: number } | null {
  const size = sim.config.migrationRegionSize;
  const food = foodByRegion(sim.world, size);
  const current = regionKeyOf(group.x, group.y, size);
  const population = new Map<string, number>();
  for (const agent of sim.agents) {
    if (!agent.alive) continue;
    const key = regionKeyOf(agent.x, agent.y, size);
    population.set(key, (population.get(key) ?? 0) + 1);
  }
  let best: { key: string; score: number } | null = null;
  for (const [key, amount] of food) {
    if (key === current) continue;
    const crowd = population.get(key) ?? 0;
    if (crowd > 6) continue; // avoid moving into someone else's crowd
    const score = amount / (1 + crowd);
    if (!best || score > best.score) best = { key, score };
  }
  if (!best) return null;
  const center = regionCenter(best.key, size);
  return { x: center.x, y: center.y };
}

/** Normalised food abundance of the group's current region (0..1). */
function regionFoodScore(sim: Simulation, group: Group): number {
  const size = sim.config.migrationRegionSize;
  const food = foodByRegion(sim.world, size);
  const max = maxOf(food);
  if (max <= 0) return 0;
  const key = regionKeyOf(group.x, group.y, size);
  return (food.get(key) ?? 0) / max;
}

/** Whether an agent is trusted enough by a group member to share food (rules). */
export function isTrustedEnough(sim: Simulation, agent: Agent, targetId: number): boolean {
  return trustStrength(agent, targetId) >= 30;
}

export function rememberDecision(agent: Agent, sim: Simulation, message: string): void {
  remember(agent, { type: "governance", importance: 40, relatedAgentId: null, description: message }, sim.day, sim.config);
}

// re-exported for the inspector / observer
export { skillLevel };
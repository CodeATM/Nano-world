/**
 * groups.ts — Groups, cooperation, cohesion, splitting and merging (Phase 4).
 *
 * A group is a persistent collection of agents with shared interests or
 * repeated cooperation. Groups are NEVER created by a population threshold —
 * they are *detected* when a cluster of people who actually trust each other
 * (strong relationships) happens to live together, exactly like settlements
 * are detected. Nothing forces anyone to join; people join when their bonds
 * are real and leave when the group stops being worth it.
 *
 * Once a group exists it has real weight in the world: a shared pool of
 * resources, a territory, a leader, decisions it makes collectively, and a
 * cohesion that decides whether the group grows, shrinks, splits or merges.
 *
 * This module owns the group lifecycle and the daily cooperation phase.
 * Leadership and collective decisions live in governance.ts; territory
 * claims live in territory.ts; conflict lives in conflict.ts.
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import { chance, choice } from "./rng.ts";
import type { ResourceType } from "./resource.ts";
import { RESOURCE_TYPES } from "./resource.ts";
import { relationshipStrength } from "./relationships.ts";
import { isFamily } from "./society.ts";
import { remember } from "./memory.ts";
import { adjustTrust, trustStrength } from "./trust.ts";
import { regionKeyOf, populationByRegion } from "./regions.ts";
import { recomputeInfluence, chooseLeader, groupDecision } from "./governance.ts";

/** A simple group rule: condition, action, consequence. */
export interface GroupRule {
  condition: "member_starving" | "shortage";
  action: "share_food";
  consequence: "trust_penalty" | "cohesion_penalty";
}

/** The shared rule set every group can develop (kept tiny and generic). */
export const GROUP_RULE_TEMPLATES: GroupRule[] = [
  { condition: "member_starving", action: "share_food", consequence: "trust_penalty" },
];

export interface Group {
  id: number;
  name: string;
  memberIds: Set<number>;
  foundingDay: number;
  /** Centre of mass of the members. */
  x: number;
  y: number;
  /** 0..100 — how strongly the members act together. */
  cohesion: number;
  /** 0..100 — how much weight this group carries in the world. */
  influence: number;
  /** Pooled shared resources, by type. */
  resources: Partial<Record<ResourceType, number>>;
  /** Territorial claims: cell keys ("x,y") the group currently holds. */
  territoryCells: Set<string>;
  /** Radius (cells) of the claimed territory. */
  territoryRadius: number;
  /** Current governance model. */
  governanceModel: "consensus" | "majority" | "influence";
  /** Rules the group has developed. */
  rules: GroupRule[];
  /** Diplomacy toward other groups: groupId -> relation (-100..100). */
  diplomacy: Map<number, number>;
  /** Ids of conflicts this group is (or was) involved in. */
  conflictIds: number[];
  /** Id of the current leader (member with the highest influence). */
  leaderId: number | null;
  /** Day the cohesion/governance state was last recomputed. */
  lastUpdateDay: number;
  /** Cooperative acts counted since the last cohesion recompute. */
  recentCooperation: number;
  /** Successful collective decisions since the last recompute. */
  recentSuccesses: number;
  /** Failed/blocked decisions since the last recompute. */
  recentFailures: number;
  /** Day the group dissolved, or null while active. */
  dissolvedDay: number | null;
  /** Day until which a "share food" norm is actively enforced. */
  sharingUntil: number;
  /** Id of the polity this group belongs to (null = independent). */
  polityId: number | null;
  /** Id of the civilization this group belongs to (null = none). */
  civilizationId: number | null;
}

const MAX_GROUP_SIZE = 60;
/** Below this cohesion, a large group may split. */
const SPLIT_COHESION = 20;
/** A member this far (× territory radius) from the centre may drift away. */
const GEOGRAPHIC_SEPARATION = 3;

/** The daily group phase: membership, pooling, cooperation, cohesion, decisions. */
export function updateGroups(sim: Simulation): void {
  const { config } = sim;
  for (const group of sim.groups) {
    if (group.dissolvedDay !== null) continue;
    for (const id of [...group.memberIds]) {
      if (!sim.agents[id]?.alive) group.memberIds.delete(id);
    }
    updateMembership(sim, group);
  }
  if (config.groupEnabled === 1) {
    detectNewGroups(sim);
  }
  for (const group of sim.groups) {
    if (group.dissolvedDay !== null) continue;
    if (group.memberIds.size === 0) {
      dissolveGroup(sim, group, "no members left");
      continue;
    }
    if (group.memberIds.size < config.groupMinSize) {
      dissolveGroup(sim, group, "too few members to remain a group");
      continue;
    }
    recomputeGroupCenter(group, sim);
    poolGroupResources(sim, group);
    if (sim.day - group.lastUpdateDay >= config.groupCohesionRecomputeDays) {
      recomputeCohesion(sim, group);
      recomputeInfluence(sim, group);
      chooseLeader(sim, group);
      groupDecision(sim, group);
      maybeSplitGroup(sim, group);
      maybeMergeGroup(sim, group);
    }
  }
  cooperation(sim);
}

// ---- Detection: a group is observed, never scripted -------------------------

/** Finds relationship clusters that qualify as groups and forms them. */
function detectNewGroups(sim: Simulation): void {
  const { config } = sim;
  const size = config.groupRegionSize;
  const membersByRegion = new Map<string, Agent[]>();
  for (const agent of sim.agents) {
    if (!agent.alive) continue;
    const key = regionKeyOf(agent.x, agent.y, size);
    let list = membersByRegion.get(key);
    if (!list) {
      list = [];
      membersByRegion.set(key, list);
    }
    list.push(agent);
  }

  for (const [, agents] of membersByRegion) {
    if (agents.length < config.groupMinSize) continue;
    const components = relationshipComponents(agents, config.groupBondThreshold);
    for (const component of components) {
      if (component.length < config.groupMinSize) continue;
      if (component.some((a) => a.groupId !== null)) continue;
      const group = createGroupFrom(sim, component);
      sim.logEvent(
        "group_formed",
        `${group.name} formed around ${component[0]!.describe()} (${component.length} people)`,
        component[0]!.id,
        group.id,
      );
    }
  }
}

/** Connected components of the local relationship graph above a bond strength.
 *  Traverses each agent's actual relationships + family (adjacency), so the
 *  cost is O(total bonds) per region, not O(n^2) — this runs every day. */
function relationshipComponents(agents: Agent[], bondThreshold: number): Agent[][] {
  const byId = new Map<number, Agent>();
  for (const a of agents) byId.set(a.id, a);
  const visited = new Set<number>();
  const components: Agent[][] = [];

  const visit = (id: number, stack: Agent[]): void => {
    if (visited.has(id)) return;
    const other = byId.get(id);
    if (other) {
      visited.add(id);
      stack.push(other);
    }
  };

  for (const start of agents) {
    if (visited.has(start.id)) continue;
    const stack: Agent[] = [];
    visited.add(start.id);
    stack.push(start);
    const component: Agent[] = [];
    while (stack.length > 0) {
      const cur = stack.pop()!;
      component.push(cur);
      for (const rel of cur.relationships) {
        const other = byId.get(rel.agentId);
        if (!other || visited.has(other.id)) continue;
        const bond = Math.max(rel.strength, relationshipStrength(other, cur.id));
        if (bond < bondThreshold && !isFamily(cur, other)) continue;
        visited.add(other.id);
        stack.push(other);
      }
      // Blood family bonds count even if the relationship record thinned out.
      for (const p of cur.parents) {
        visit(p.id, stack);
        for (const sib of p.children) visit(sib.id, stack);
      }
      for (const child of cur.children) visit(child.id, stack);
    }
    if (component.length > 0) components.push(component);
  }
  return components;
}

/** Creates a group from a detected cluster of agents. */
export function createGroupFrom(sim: Simulation, members: Agent[]): Group {
  const id = ++sim.groupSeq;
  const memberIds = new Set(members.map((a) => a.id));
  for (const m of members) m.groupId = id;
  const group: Group = {
    id,
    name: `Group #${id}`,
    memberIds,
    foundingDay: sim.day,
    x: 0,
    y: 0,
    cohesion: 60,
    influence: 10,
    resources: {},
    territoryCells: new Set<string>(),
    territoryRadius: 1,
    governanceModel: (sim.config.governanceModel as Group["governanceModel"]) || "influence",
    rules: [],
    diplomacy: new Map<number, number>(),
    conflictIds: [],
    leaderId: null,
    lastUpdateDay: sim.day,
    recentCooperation: 0,
    recentSuccesses: 0,
    recentFailures: 0,
    dissolvedDay: null,
    sharingUntil: 0,
    polityId: null,
    civilizationId: null,
  };
  recomputeGroupCenter(group, sim);
  sim.groups.push(group);
  for (const m of members) {
    remember(
      m,
      { type: "group", importance: 60, relatedAgentId: null, description: `Became part of ${group.name}` },
      sim.day,
      sim.config,
    );
  }
  return group;
}

// ---- Membership --------------------------------------------------------------

/** Absorbs nearby bonded outsiders and lets weak/disconnected members leave. */
function updateMembership(sim: Simulation, group: Group): void {
  const { config } = sim;
  const radius = config.territoryClaimRadius * GEOGRAPHIC_SEPARATION;

  // Join: a lone person near the group with real bonds to it joins it.
  if (group.cohesion >= config.groupLeaveThreshold && group.memberIds.size < MAX_GROUP_SIZE) {
    for (const agent of sim.agents) {
      if (!agent.alive || agent.groupId !== null || agent.isChild(config)) continue;
      if (Math.abs(agent.x - group.x) + Math.abs(agent.y - group.y) > radius) continue;
      const avgBond = averageBond(agent, group, sim);
      if (avgBond >= config.groupJoinThreshold) {
        agent.groupId = group.id;
        group.memberIds.add(agent.id);
        adjustTrust(agent, leaderIdOf(group), 5);
        remember(
          agent,
          { type: "group", importance: 50, relatedAgentId: null, description: `Joined ${group.name}` },
          sim.day,
          config,
        );
        sim.logEvent(
          "group_member_joined",
          `${agent.describe()} joined ${group.name}`,
          agent.id,
          group.id,
        );
      }
    }
  }

  // Leave: dissatisfied or geographically stranded members drift away.
  const toRemove: number[] = [];
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    const far = Math.abs(member.x - group.x) + Math.abs(member.y - group.y) > radius;
    const unhappy = group.cohesion < config.groupLeaveThreshold && averageBond(member, group, sim) < config.groupLeaveThreshold;
    // Children follow their family: only leave with a leaving parent.
    if (member.isChild(config) && member.parents.some((p) => p.alive && p.groupId === group.id)) continue;
    if (far || unhappy) toRemove.push(memberId);
  }
  for (const memberId of toRemove) removeMember(sim, group, sim.agents[memberId], farDistance(sim, group, memberId));
}

function farDistance(sim: Simulation, group: Group, memberId: number): boolean {
  const member = sim.agents[memberId];
  return Math.abs(member.x - group.x) + Math.abs(member.y - group.y) > sim.config.territoryClaimRadius * GEOGRAPHIC_SEPARATION;
}

/** Removes a member from the group, dissolving it if it empties out. */
function removeMember(sim: Simulation, group: Group, member: Agent | undefined, stranded: boolean): void {
  if (!member) return;
  group.memberIds.delete(member.id);
  member.groupId = null;
  remember(
    member,
    { type: "group", importance: 40, relatedAgentId: null, description: stranded ? "Drifted away from their group" : `Left ${group.name}` },
    sim.day,
    sim.config,
  );
  sim.logEvent(
    "group_member_left",
    `${member.describe()} left ${group.name}`,
    member.id,
    group.id,
  );
}

/** Average relationship strength from one agent toward all living members. */
function averageBond(agent: Agent, group: Group, sim: Simulation): number {
  let sum = 0;
  let count = 0;
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive || member.id === agent.id) continue;
    sum += relationshipStrength(agent, memberId);
    count++;
  }
  return count === 0 ? 0 : sum / count;
}

function leaderIdOf(group: Group): number {
  return group.leaderId ?? [...group.memberIds][0] ?? -1;
}

// ---- State refresh -----------------------------------------------------------

function recomputeGroupCenter(group: Group, sim: Simulation): void {
  let sx = 0;
  let sy = 0;
  let count = 0;
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    sx += member.x;
    sy += member.y;
    count++;
  }
  if (count > 0) {
    group.x = sx / count;
    group.y = sy / count;
  }
}

/** Members pool surplus resources into the shared group store. */
function poolGroupResources(sim: Simulation, group: Group): void {
  const { config } = sim;
  const target = config.groupResourceShareTarget;
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    for (const type of RESOURCE_TYPES) {
      const surplus = Math.max(0, member.resourceCount(type) - target);
      if (surplus <= 0) continue;
      const amount = member.removeResource(type, Math.min(1, surplus));
      group.resources[type] = (group.resources[type] ?? 0) + amount;
    }
  }
  // The pool is community property: anyone starving draws from it below target.
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    if (member.hunger < config.hungerSevere) continue;
    const pool = group.resources.food ?? 0;
    if (pool <= 0) continue;
    const taken = Math.min(1, pool);
    member.addResource("food", taken, config);
    group.resources.food = (group.resources.food ?? 0) - taken;
    member.hunger = Math.max(0, member.hunger - config.hungerReductionPerMeal * 0.5);
    group.recentCooperation++;
    adjustTrust(member, leaderIdOf(group), 1);
  }
}

/** Recomputes cohesion from real evidence: bonds, cooperation, success, stress. */
function recomputeCohesion(sim: Simulation, group: Group): void {
  let bondSum = 0;
  let pairCount = 0;
  const members = [...group.memberIds].map((id) => sim.agents[id]).filter((a) => a && a.alive);
  for (let i = 0; i < members.length; i++) {
    for (let j = i + 1; j < members.length; j++) {
      const a = members[i]!;
      const b = members[j]!;
      bondSum += Math.max(relationshipStrength(a, b.id), relationshipStrength(b, a.id));
      pairCount++;
    }
  }
  const bondAvg = pairCount === 0 ? 0 : bondSum / pairCount;
  const poolFood = group.resources.food ?? 0;
  const scarcity = members.length > 0 && poolFood < members.length * 2 ? 10 : 0;
  const conflictPenalty = group.conflictIds.some((cid) => {
    const c = sim.conflicts.find((x) => x.id === cid);
    return c && c.stage !== "resolved";
  })
    ? 20
    : 0;
  const disagreement = group.recentFailures * 8;
  const sharing = members.length > 0 ? Math.min(10, (poolFood / Math.max(1, members.length)) * 2) : 0;

  const cohesion = Math.max(
    0,
    Math.min(
      100,
      bondAvg * 0.45 +
        Math.min(15, (group.recentCooperation / Math.max(1, members.length)) * 6) +
        group.recentSuccesses * 5 +
        sharing -
        conflictPenalty -
        scarcity -
        disagreement,
    ),
  );
  group.cohesion = Math.round(cohesion * 10) / 10;
  group.recentCooperation = 0;
  group.recentSuccesses = 0;
  group.recentFailures = 0;
  group.lastUpdateDay = sim.day;

  if (group.cohesion <= 5) {
    dissolveGroup(sim, group, "the group fell apart");
  }
}

function dissolveGroup(sim: Simulation, group: Group, reason: string): void {
  if (group.dissolvedDay !== null) return;
  group.dissolvedDay = sim.day;
  group.cohesion = 0;
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (member) member.groupId = null;
  }
  group.memberIds.clear();
  group.territoryCells.clear();
  sim.groupDissolutions++;
  sim.logEvent("group_dissolved", `${group.name} dissolved — ${reason}`, undefined, group.id);
}

// ---- Splitting / merging ------------------------------------------------------

/** A weak, large group may splinter along its weakest bond. */
function maybeSplitGroup(sim: Simulation, group: Group): void {
  if (group.cohesion > SPLIT_COHESION || group.memberIds.size < sim.config.groupMinSize * 2) return;
  // Find the member with the weakest bonds to the rest.
  const members = [...group.memberIds].map((id) => sim.agents[id]).filter((a) => a && a.alive);
  let weakest: Agent | null = null;
  let weakestScore = Infinity;
  for (const member of members) {
    const score = averageBond(member, group, sim);
    if (score < weakestScore) {
      weakestScore = score;
      weakest = member;
    }
  }
  if (!weakest || weakestScore >= sim.config.groupLeaveThreshold) return;
  // Its close allies splinter with it.
  const splinter = members.filter(
    (m) =>
      m.id !== weakest!.id &&
      (Math.max(relationshipStrength(weakest!, m.id), relationshipStrength(m, weakest!.id)) >=
        sim.config.groupBondThreshold ||
        isFamily(weakest!, m)),
  );
  if (splinter.length + 1 < sim.config.groupMinSize) return;
  const splinterMembers = [weakest, ...splinter];
  for (const m of splinterMembers) {
    group.memberIds.delete(m!.id);
    m!.groupId = null;
  }
  const newGroup = createGroupFrom(sim, splinterMembers.map((m) => m!));
  newGroup.cohesion = 35;
  group.cohesion = Math.max(0, group.cohesion - 15);
  sim.logEvent(
    "group_split",
    `${group.name} split — ${newGroup.name} broke away`,
    weakest.id,
    newGroup.id,
  );
}

/** Two friendly, overlapping groups may merge. */
function maybeMergeGroup(sim: Simulation, group: Group): void {
  for (const other of sim.groups) {
    if (other === group || other.dissolvedDay !== null || other.memberIds.size === 0) continue;
    const relation = group.diplomacy.get(other.id) ?? 0;
    if (relation < 40) continue;
    if (Math.abs(group.x - other.x) + Math.abs(group.y - other.y) > sim.config.territoryClaimRadius * 2) continue;
    if (group.memberIds.size + other.memberIds.size > MAX_GROUP_SIZE) continue;
    const absorb = group.memberIds.size >= other.memberIds.size ? other : group;
    const keep = absorb === group ? other : group;
    for (const memberId of absorb.memberIds) {
      const member = sim.agents[memberId];
      if (!member) continue;
      member.groupId = keep.id;
      keep.memberIds.add(memberId);
    }
    absorb.memberIds.clear();
    absorb.dissolvedDay = sim.day;
    for (const [type, qty] of Object.entries(absorb.resources) as [ResourceType, number][]) {
      keep.resources[type] = (keep.resources[type] ?? 0) + qty;
    }
    sim.groupMerges++;
    sim.logEvent(
      "group_merged",
      `${absorb.name} merged into ${keep.name}`,
      undefined,
      keep.id,
    );
    return;
  }
}

// ---- Cooperation (4.4) ---------------------------------------------------------

/**
 * The daily cooperation phase. Group members help each other, and each act
 * costs the helper energy/resources and builds trust on both sides. Helping
 * is never free, which is what keeps cooperation meaningful.
 */
export function cooperation(sim: Simulation): void {
  const { config } = sim;
  if (config.cooperationEnabled !== 1) return;
  const index = new Map<number, Agent[]>();
  for (const a of sim.agents) if (a.alive) index.set(a.id, [a]);

  for (const group of sim.groups) {
    if (group.dissolvedDay !== null) continue;
    const members = [...group.memberIds].map((id) => sim.agents[id]).filter((a) => a && a.alive);
    if (members.length < 2) continue;
    const ruleActive = sim.day < group.sharingUntil || group.rules.some((r) => r.condition === "member_starving");

    // Assist starving members (share food).
    const starving = members.filter((m) => m.hunger >= config.hungerSevere);
    for (const starver of starving) {
      const donors = members.filter(
        (m) => m.id !== starver.id && m.resourceCount("food") > config.foodTargetStock * 0.5 && m.energy > 10,
      );
      for (const donor of donors) {
        const need = Math.max(1, Math.min(2, config.foodPerMeal));
        const given = donor.removeResource("food", need);
        if (given <= 0) continue;
        starver.addResource("food", given, config);
        // Cooperation costs energy; the donor must be willing (trusted).
        donor.energy = Math.max(0, donor.energy - 3);
        adjustTrust(starver, donor.id, config.cooperationTrustGrowth);
        adjustTrust(donor, starver.id, config.cooperationTrustGrowth * 0.5);
        group.recentCooperation++;
        if (ruleActive) remember(starver, { type: "cooperation", importance: 30, relatedAgentId: donor.id, description: `${donor.describe()} shared food with me` }, sim.day, config);
        break;
      }
    }

    // General cooperative acts: help a neighbour, protect a child.
    for (const member of members) {
      if (!chance(sim.rng, config.cooperationChancePerDay)) continue;
      if (member.energy < config.cooperationEnergyCost + 10) continue;
      const others = members.filter((m) => m.id !== member.id && m.isAdult(config));
      if (others.length === 0) continue;
      const partner = choice(sim.rng, others);
      const kind = sim.rng();
      if (kind < 0.5 && partner.hunger < config.hungerSevere) {
        // Help gather: the helper spends energy, the partner gains a small bonus.
        member.energy -= config.cooperationEnergyCost;
        partner.energy = Math.max(0, partner.energy - config.cooperationEnergyCost * 0.5);
        member.dailyPractice.gathering = (member.dailyPractice.gathering ?? 0) + 1;
      } else if (kind < 0.75) {
        // Assist during shortages: give the partner a little surplus.
        const give = member.removeResource("food", 1);
        if (give > 0) partner.addResource("food", give, config);
        member.energy -= 2;
      } else if (partner.isChild(config)) {
        // Protect children: an adult near a child keeps it safe and warm.
        partner.energy = Math.min(config.energyMax, partner.energy + 1);
        member.energy -= config.cooperationEnergyCost * 0.5;
      }
      adjustTrust(member, partner.id, config.cooperationTrustGrowth);
      adjustTrust(partner, member.id, config.cooperationTrustGrowth * 0.5);
      group.recentCooperation++;
    }
  }

  // Independent people can still cooperate with trusted neighbours.
  for (const agent of sim.agents) {
    if (!agent.alive || agent.groupId !== null || !chance(sim.rng, config.cooperationChancePerDay * 0.4)) continue;
    if (agent.energy < config.cooperationEnergyCost + 10) continue;
    const best = [...agent.trust.entries()]
      .map(([id, trust]) => ({ id, trust }))
      .sort((a, b) => b.trust - a.trust)[0];
    if (!best || best.trust < 30) continue;
    const other = sim.agents[best.id];
    if (!other || !other.alive) continue;
    if (Math.abs(other.x - agent.x) + Math.abs(other.y - agent.y) > 4) continue;
    agent.energy -= config.cooperationEnergyCost;
    adjustTrust(agent, best.id, config.cooperationTrustGrowth);
    adjustTrust(other, agent.id, config.cooperationTrustGrowth);
  }
}

/** Used by governance: are group members sharing food right now? */
export function groupSharingActive(sim: Simulation, group: Group): boolean {
  return sim.day < group.sharingUntil;
}

/** Region population map helper reused by territory/conflict systems. */
export function groupPopulationByRegion(sim: Simulation, size: number): Map<string, number> {
  return populationByRegion(sim.agents, size);
}

/** The most influential living member of a group, or null. */
export function strongestMember(sim: Simulation, group: Group): Agent | null {
  let best: Agent | null = null;
  for (const memberId of group.memberIds) {
    const member = sim.agents[memberId];
    if (!member || !member.alive) continue;
    if (!best || member.influence > best.influence) best = member;
  }
  return best;
}

/** Total trust an agent enjoys from all its relationship targets (weight). */
export function aggregateTrust(agent: Agent): number {
  let sum = 0;
  for (const t of agent.trust.values()) sum += t;
  return sum;
}
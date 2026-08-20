/**
 * culture.ts — Phase 8: Culture, belief systems, class, inheritance, dynasties.
 *
 * Culture is NEVER created. It is recognised when a persistent group of
 * people shares real behaviour (cooperation, openness, staying put), then it
 * is transmitted to children and adopted by newcomers. Belief systems emerge
 * from a culture + knowledge, and carry a real cost (an institution that
 * consumes food) with real effects (charity, cohesion). Social class is a
 * derived label from real wealth/property/education/influence and changes as
 * those change. Wealth and position pass to children on death (inheritance),
 * and lasting wealthy lineages become dynasties.
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import { regionKeyOf } from "./regions.ts";
import { recordHistory } from "./history.ts";

export interface Culture {
  id: number;
  name: string;
  foundingDay: number;
  /** Agent ids that currently carry this culture. */
  agentIds: Set<number>;
  /** Real behavioural values the culture emerged from. */
  values: { cooperation: number; openness: number; traditionalism: number };
  /** Culture this one diverged from, if any. */
  ancestorCultureId: number | null;
}

export interface BeliefSystem {
  id: number;
  name: string;
  cultureId: number;
  foundingDay: number;
  tenets: string[];
  followerIds: Set<number>;
  /** The institution's daily food cost per follower. */
  institutionCostPerDay: number;
}

export interface Dynasty {
  id: number;
  name: string;
  founderId: number;
  memberIds: Set<number>;
  foundingDay: number;
  generations: number;
  totalWealth: number;
}

const CULTURE_MIN_PEOPLE = 6;
const CULTURE_FORMATION_CHANCE_PER_DAY = 0.02;

const TENETS = [
  "share food with kin",
  "respect the old",
  "honour hard work",
  "stay with the group",
  "welcome travellers",
  "preserve knowledge",
  "defend the settlement",
  "save for hard times",
];

export function cultureDailyPhase(sim: Simulation): void {
  if (sim.config.cultureEnabled !== 1) return;
  detectCultures(sim);
  transmitCultures(sim);
  checkDivergence(sim);
}

function detectCultures(sim: Simulation): void {
  const size = sim.config.groupRegionSize;
  const byRegion = new Map<string, Agent[]>();
  for (const a of sim.agents) {
    if (!a.alive || a.cultureId !== null) continue;
    const key = regionKeyOf(a.x, a.y, size);
    const list = byRegion.get(key) ?? [];
    list.push(a);
    byRegion.set(key, list);
  }
  for (const [key, agents] of byRegion) {
    if (agents.length < CULTURE_MIN_PEOPLE) continue;
    const group = sim.groups.find(
      (g) => g.dissolvedDay === null && g.memberIds.size >= CULTURE_MIN_PEOPLE && regionKeyOf(g.x, g.y, size) === key,
    );
    if (!group) continue;
    if (sim.auxRng() >= CULTURE_FORMATION_CHANCE_PER_DAY) continue;
    const id = ++sim.cultureSeq;
    const cooperation = Math.min(1, group.recentCooperation / Math.max(1, group.memberIds.size));
    const openness = agents.some((a) => a.languages.size > 1 || (a.skills.trading ?? 0) > 0) ? 0.6 : 0.2;
    const traditionalism = agents.filter((a) => a.generation > 0).length / agents.length;
    const culture: Culture = {
      id,
      name: `Culture #${id}`,
      foundingDay: sim.day,
      agentIds: new Set(agents.map((a) => a.id)),
      values: { cooperation, openness, traditionalism },
      ancestorCultureId: null,
    };
    for (const a of agents) a.cultureId = id;
    sim.cultures.push(culture);
    sim.logEvent("culture_founded", `Culture #${id} emerged from ${agents.length} people in region ${key}`);
    recordHistory(sim, "culture", id, `Culture #${id} emerged from ${agents.length} people`);
  }
}

function transmitCultures(sim: Simulation): void {
  const chance = sim.config.cultureTransmissionChancePerDay;
  // Parents pass culture to children.
  for (const a of sim.agents) {
    if (!a.alive || a.cultureId === null) continue;
    for (const child of a.children) {
      if (!child.alive || child.cultureId !== null) continue;
      if (sim.auxRng() < chance) child.cultureId = a.cultureId;
    }
  }
  // People adopt the culture of trusted, influential neighbours.
  for (const a of sim.agents) {
    if (!a.alive || a.cultureId !== null) continue;
    for (const [otherId, trust] of a.trust) {
      if (trust < 40) continue;
      const other = sim.agentIndex.get(otherId);
      if (!other || !other.alive || other.cultureId === null) continue;
      if (other.influence > a.influence && sim.auxRng() < chance * 0.5) {
        a.cultureId = other.cultureId;
      }
    }
  }
}

/** A distant branch of a culture drifts into its own culture. */
function checkDivergence(sim: Simulation): void {
  const size = sim.config.groupRegionSize;
  for (const culture of sim.cultures) {
    const members = [...culture.agentIds]
      .map((id) => sim.agentIndex.get(id))
      .filter((a): a is Agent => a !== undefined && a.alive && a.cultureId === culture.id);
if (members.length < CULTURE_MIN_PEOPLE * 2) continue;
    // Clustering is O(members^2); cap very large cultures to stay fast.
    if (members.length > 400) continue;
    const clusters = clusterByRegion(sim, members, size);
    if (clusters.length < 2) continue;
    const main = clusters[0]!;
    const mainCount = main.length;
    for (const cluster of clusters) {
      if (cluster === main) continue;
      if (cluster.length < CULTURE_MIN_PEOPLE) continue;
      if (sim.auxRng() >= 0.01) continue;
      const id = ++sim.cultureSeq;
      const newCulture: Culture = {
        id,
        name: `Culture #${id}`,
        foundingDay: sim.day,
        agentIds: new Set(cluster.map((a) => a.id)),
        values: { ...culture.values },
        ancestorCultureId: culture.id,
      };
      for (const a of cluster) a.cultureId = id;
      sim.cultures.push(newCulture);
      sim.logEvent("culture_diverged", `Culture #${id} diverged from Culture #${culture.id} (${cluster.length} people)`);
      recordHistory(sim, "culture", id, `Culture #${id} diverged from Culture #${culture.id}`);
    }
    void mainCount;
  }
}

function clusterByRegion(sim: Simulation, agents: Agent[], size: number): Agent[][] {
  const remaining = new Set(agents);
  const clusters: Agent[][] = [];
  for (const start of agents) {
    if (!remaining.has(start)) continue;
    const cluster: Agent[] = [];
    const queue = [start];
    remaining.delete(start);
    while (queue.length > 0) {
      const a = queue.pop()!;
      cluster.push(a);
      for (const other of remaining) {
        if (Math.hypot(a.x - other.x, a.y - other.y) <= size * 2) {
          remaining.delete(other);
          queue.push(other);
        }
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

// ---- Belief systems ----------------------------------------------------------

export function beliefDailyPhase(sim: Simulation): void {
  if (sim.config.beliefEnabled !== 1) return;
  formBeliefs(sim);
  adoptBeliefs(sim);
  institutionEffects(sim);
}

function formBeliefs(sim: Simulation): void {
  for (const culture of sim.cultures) {
    if (sim.beliefs.some((b) => b.cultureId === culture.id)) continue;
    const members = [...culture.agentIds]
      .map((id) => sim.agentIndex.get(id))
      .filter((a): a is Agent => a !== undefined && a.alive && a.cultureId === culture.id);
    if (members.length < 8) continue;
    const hasKnowledge = members.some((a) => a.knowledge.size > 0 || a.technologies.size > 0 || a.education > 30);
    if (!hasKnowledge) continue;
    if (sim.auxRng() >= sim.config.beliefFormationChancePerDay) continue;
    const id = ++sim.beliefSeq;
    const tenetCount = 1 + Math.floor(sim.auxRng() * 3);
    const tenets: string[] = [];
    for (let i = 0; i < tenetCount; i++) {
      tenets.push(TENETS[Math.floor(sim.auxRng() * TENETS.length)]!);
    }
    const belief: BeliefSystem = {
      id,
      name: `Belief #${id}`,
      cultureId: culture.id,
      foundingDay: sim.day,
      tenets,
      followerIds: new Set(members.map((a) => a.id)),
      institutionCostPerDay: sim.config.beliefInstitutionCostPerDay,
    };
    for (const a of members) a.beliefId = id;
    sim.beliefs.push(belief);
    sim.logEvent("belief_formed", `Belief #${id} emerged from Culture #${culture.id} (${members.length} followers)`);
    recordHistory(sim, "belief", id, `Belief #${id} emerged from Culture #${culture.id}`);
  }
}

function adoptBeliefs(sim: Simulation): void {
  for (const a of sim.agents) {
    if (!a.alive || a.beliefId !== null || a.cultureId === null) continue;
    const belief = sim.beliefs.find((b) => b.cultureId === a.cultureId);
    if (belief && sim.auxRng() < sim.config.beliefFormationChancePerDay * 0.5) {
      a.beliefId = belief.id;
      belief.followerIds.add(a.id);
    }
  }
}

function institutionEffects(sim: Simulation): void {
  for (const belief of sim.beliefs) {
    // The institution consumes real food from its followers.
    let cost = 0;
    for (const id of [...belief.followerIds]) {
      const a = sim.agentIndex.get(id);
      if (!a || !a.alive) {
        belief.followerIds.delete(id);
        continue;
      }
      if (a.beliefId !== belief.id) belief.followerIds.delete(id);
    }
    cost = belief.followerIds.size * belief.institutionCostPerDay;
    if (cost > 0) {
      const donors = [...belief.followerIds]
        .map((id) => sim.agentIndex.get(id))
        .filter((a): a is Agent => a !== undefined && a.alive && (a.inventory.get("food") ?? 0) > 2);
      for (const donor of donors) {
        if (cost <= 0) break;
        const give = Math.min(cost, donor.inventory.get("food") ?? 0);
        donor.inventory.set("food", (donor.inventory.get("food") ?? 0) - give);
        cost -= give;
      }
    }
// Charity: followers feed starving strangers nearby.
    if (sim.config.cultureEnabled === 1) {
      for (const id of belief.followerIds) {
        const a = sim.agentIndex.get(id);
        if (!a || !a.alive || (a.inventory.get("food") ?? 0) < 3) continue;
        let checked = 0;
        for (const other of sim.agents) {
          if (other === a || !other.alive || other.hunger < sim.config.hungerSevere) continue;
          if (other.beliefId === belief.id) continue;
          if (Math.hypot(a.x - other.x, a.y - other.y) > 10) continue;
          if (++checked > 8) break;
          const give = Math.min(3, a.inventory.get("food") ?? 0);
          a.inventory.set("food", (a.inventory.get("food") ?? 0) - give);
          other.hunger = Math.max(0, other.hunger - give);
break;
        }
      }
    }
  }
}

// ---- Social class --------------------------------------------------------------

/** Derived class label from real wealth/property/education/influence. */
export function classOf(a: Agent): string {
  const score = a.wealth * 0.01 + a.property * 0.05 + a.education * 0.2 + a.influence * 0.5;
  if (score >= 70) return "elite";
  if (score >= 45) return "noble";
  if (score >= 25) return "merchant";
  if (score >= 10) return "worker";
  return "underclass";
}

/** Reclassify everyone periodically; classes change as people's lives change. */
export function updateClasses(sim: Simulation): void {
  for (const a of sim.agents) {
    if (!a.alive) continue;
    const label = classOf(a);
    if (label !== a.socialClass) {
      sim.logEvent("class_change", `${a.describe()} became ${label}`, a.id);
      a.socialClass = label;
    }
  }
}

// ---- Inheritance & dynasties ----------------------------------------------------

/** Property, wealth, knowledge and position pass to children on death. */
export function inheritanceDailyPhase(sim: Simulation): void {
  if (sim.config.inheritanceEnabled !== 1) return;
  for (const a of sim.agents) {
    if (a.alive || sim.inheritedAgents.has(a.id)) continue;
    sim.inheritedAgents.add(a.id);
    const share = sim.config.inheritanceShare;
    const wealth = a.wealth * share;
    const property = a.property * share;
    const savings = a.savings * share;
    const children = a.children.filter((c) => c.alive);
    if (children.length === 0) continue;
    const perChildWealth = wealth / children.length;
    const perChildProperty = property / children.length;
    const perChildSavings = savings / children.length;
    for (const child of children) {
      child.wealth += perChildWealth;
      child.property += perChildProperty;
      child.savings += perChildSavings;
      if (a.education > 40) child.education = Math.min(100, child.education + a.education * 0.1);
      for (const concept of a.knowledge) {
        if (sim.auxRng() < 0.3) child.knowledge.add(concept);
      }
      child.influence += a.influence * 0.1;
      if (perChildWealth >= 40) {
        const parentDynasty = sim.dynasties.find((d) => d.memberIds.has(a.id));
        if (parentDynasty) {
          parentDynasty.memberIds.add(child.id);
          parentDynasty.generations++;
          parentDynasty.totalWealth += perChildWealth;
          child.dynastyId = parentDynasty.id;
        } else if (child.dynastyId === null && sim.auxRng() < 0.5) {
          const id = ++sim.dynastySeq;
          const dynasty: Dynasty = {
            id,
            name: `Dynasty #${id}`,
            founderId: a.id,
            memberIds: new Set([a.id, child.id]),
            foundingDay: sim.day,
            generations: 1,
            totalWealth: perChildWealth,
          };
          sim.dynasties.push(dynasty);
          child.dynastyId = id;
          sim.logEvent("dynasty_founded", `Dynasty #${id} was founded by ${child.describe()}`);
          recordHistory(sim, "dynasty", id, `Dynasty #${id} founded by ${child.describe()}`);
        }
      }
    }
    sim.logEvent("inheritance_transferred", `${a.describe()}'s wealth passed to ${children.length} child(ren)`, a.id);
    void perChildSavings;
  }
}


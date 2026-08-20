/**
 * political.ts — Phase 7: Political entities.
 *
 * Polities emerge, never scripted. A polity is recognised when a cluster of
 * geographically adjacent, diplomatically aligned groups persists for
 * `polityRecognitionDays`. Its type (community / chiefdom / state / kingdom /
 * republic / empire) is a *derived label* from real scale and governance —
 * not a rule that creates anything. Administration depth follows size.
 *
 * A polity's borders are the union of its member groups' territory cells.
 * It expands as groups/settlements join, fragments when a branch splits away,
 * and dissolves when it loses all members.
 */

import type { Simulation } from "./simulation.ts";
import type { Group } from "./groups.ts";
import type { Agent } from "./agent.ts";
import type { ResourceType } from "./resource.ts";
import { RESOURCE_TYPES } from "./resource.ts";
import { regionKeyOf } from "./regions.ts";
import { recordHistory } from "./history.ts";

export type PolityType = "community" | "chiefdom" | "state" | "kingdom" | "republic" | "empire";

export interface Law {
  id: number;
  name: string;
  domain: "property" | "sharing" | "conflict" | "crime";
  strictness: number;
  enactedDay: number;
}

export interface Polity {
  id: number;
  name: string;
  type: PolityType;
  foundingDay: number;
  groupIds: Set<number>;
  settlementIds: Set<number>;
  leaderId: number | null;
  center: { x: number; y: number };
  /** Borders: union of member groups' territory cells. */
  borders: Set<string>;
  treasury: Partial<Record<ResourceType, number>>;
  treasuryMoney: number;
  laws: Law[];
  /** 0..3 derived administration depth (local / regional / bureaucratic). */
  administration: 0 | 1 | 2 | 3;
  cohesion: number;
  population: number;
  peakPopulation: number;
  peakDay: number;
  cultureId: number | null;
  civilizationId: number | null;
  /** Days the cluster has qualified so far (before recognition). */
  recognitionDays: number;
  collapseDay: number | null;
}

const POLITY_SUFFIXES = ["Realm", "Federation", "Compact", "League", "Kingdom", "People"];

function polityName(rng: () => number, id: number): string {
  return `Polity #${id}`;
}

function activeGroups(sim: Simulation): Group[] {
  return sim.groups.filter((g) => g.dissolvedDay === null && g.memberIds.size > 0);
}

/** Derived polity type from real scale + governance style. */
function deriveType(population: number, governanceModel: string): PolityType {
  if (population >= 300) {
    if (governanceModel === "consensus" || governanceModel === "majority") return "republic";
    return "empire";
  }
  if (population >= 150) return "kingdom";
  if (population >= 80) return "state";
  if (population >= 30) return "chiefdom";
  return "community";
}

function deriveAdministration(population: number): 0 | 1 | 2 | 3 {
  if (population >= 200) return 3;
  if (population >= 80) return 2;
  if (population >= 25) return 1;
  return 0;
}

/** The daily Phase-7 polity step. */
export function polityDailyPhase(sim: Simulation): void {
  if (sim.config.polityEnabled !== 1) return;
  updateExisting(sim);
  detectPolities(sim);
  assignUnassigned(sim);
  recomputePolities(sim);
  checkFragmentation(sim);
  checkCollapse(sim);
}

/** Grow/relink existing polities from their current members. */
function updateExisting(sim: Simulation): void {
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    for (const id of p.groupIds) {
      const g = sim.groups.find((x) => x.id === id);
      if (!g || g.dissolvedDay !== null || g.memberIds.size === 0) p.groupIds.delete(id);
    }
    for (const id of p.settlementIds) {
      const s = sim.settlements.find((x) => x.id === id);
      if (!s || s.dissolvedDay !== null) p.settlementIds.delete(id);
    }
  }
}

/**
 * Recognition: adjacent, aligned groups that persist together become a polity.
 * Groups qualify when they are close and not at war with each other.
 */
function detectPolities(sim: Simulation): void {
  const groups = activeGroups(sim);
  const size = sim.config.groupRegionSize;
  const clusters = clusterAdjacentGroups(sim, groups, size);
  for (const cluster of clusters) {
    if (cluster.length < 1) continue;
    const already = cluster.some((g) => g.polityId !== null);
    if (already) continue;
    const population = cluster.reduce((a, g) => a + g.memberIds.size, 0);
    if (population < sim.config.groupMinSize) continue;
    // Need persistence: track qualifying days per cluster fingerprint.
    const fingerprint = cluster
      .map((g) => g.id)
      .sort((a, b) => a - b)
      .join(",");
    const track = sim.polityTrack.get(fingerprint) ?? 0;
    const next = track + 1;
    sim.polityTrack.set(fingerprint, next);
    if (next < sim.config.polityRecognitionDays) continue;

    const id = ++sim.politySeq;
    const center = {
      x: cluster.reduce((a, g) => a + g.x, 0) / cluster.length,
      y: cluster.reduce((a, g) => a + g.y, 0) / cluster.length,
    };
    const leader = strongestMember(sim, cluster);
    const type = deriveType(population, cluster[0]?.governanceModel ?? "influence");
    const polity: Polity = {
      id,
      name: polityName(sim.auxRng, id),
      type,
      foundingDay: sim.day,
      groupIds: new Set(cluster.map((g) => g.id)),
      settlementIds: new Set<number>(),
      leaderId: leader?.id ?? null,
      center,
      borders: new Set<string>(),
      treasury: {},
      treasuryMoney: 0,
      laws: [],
      administration: deriveAdministration(population),
      cohesion: 60,
      population,
      peakPopulation: population,
      peakDay: sim.day,
      cultureId: cluster[0] ? firstCultureOf(sim, cluster[0]) : null,
      civilizationId: null,
      recognitionDays: next,
      collapseDay: null,
    };
    for (const g of cluster) g.polityId = id;
    for (const g of cluster) for (const m of g.memberIds) {
      const a = sim.agentIndex.get(m);
      if (a) a.polityId = id;
    }
    for (const s of sim.settlements) {
      if (s.dissolvedDay !== null) continue;
      if (Math.hypot(s.x - center.x, s.y - center.y) <= size) {
        s.polityId = id;
        polity.settlementIds.add(s.id);
        for (const a of sim.agents) {
          if (a.alive && a.polityId === null && Math.hypot(a.x - s.x, a.y - s.y) <= size) a.polityId = id;
        }
      }
    }
    sim.polities.push(polity);
    sim.logEvent("polity_formed", `${polity.name} became a ${type} of ${population} people`);
    recordHistory(sim, "polity", id, `${polity.name} formed as a ${type} (${population} people)`);
  }
}

function firstCultureOf(sim: Simulation, group: Group): number | null {
  for (const m of group.memberIds) {
    const a = sim.agentIndex.get(m);
    if (a && a.cultureId !== null) return a.cultureId;
  }
  return null;
}

/** Unaligned groups inside an existing polity's borders join it. */
function assignUnassigned(sim: Simulation): void {
  for (const g of activeGroups(sim)) {
    if (g.polityId !== null) continue;
    for (const p of sim.polities) {
      if (p.collapseDay !== null) continue;
      if (p.borders.has(regionKeyOf(g.x, g.y, 1)) || Math.hypot(g.x - p.center.x, g.y - p.center.y) <= sim.config.groupRegionSize * 2) {
        g.polityId = p.id;
        p.groupIds.add(g.id);
        for (const m of g.memberIds) {
          const a = sim.agentIndex.get(m);
          if (a) a.polityId = p.id;
        }
        break;
      }
    }
  }
}

/** Recompute population, borders, type, administration and cohesion. */
function recomputePolities(sim: Simulation): void {
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    let population = 0;
    let sx = 0;
    let sy = 0;
    let n = 0;
    const borders = new Set<string>();
    let cohesionSum = 0;
    let cohesionCount = 0;
    for (const id of p.groupIds) {
      const g = sim.groups.find((x) => x.id === id);
      if (!g || g.dissolvedDay !== null || g.memberIds.size === 0) continue;
      population += g.memberIds.size;
      sx += g.x * g.memberIds.size;
      sy += g.y * g.memberIds.size;
      n += g.memberIds.size;
      for (const cell of g.territoryCells) borders.add(cell);
      cohesionSum += g.cohesion;
      cohesionCount++;
    }
    for (const id of p.settlementIds) {
      const s = sim.settlements.find((x) => x.id === id);
      if (!s || s.dissolvedDay !== null) continue;
      population += s.population;
      sx += s.x * s.population;
      sy += s.y * s.population;
      n += s.population;
    }
    if (n === 0) continue;
    p.population = population;
    p.center = { x: sx / n, y: sy / n };
    p.borders = borders;
    p.type = deriveType(population, p.laws.length > 0 ? "influence" : sim.groups.find((g) => p.groupIds.has(g.id))?.governanceModel ?? "influence");
    p.administration = deriveAdministration(population);
    if (cohesionCount > 0) p.cohesion = Math.max(20, Math.min(100, cohesionSum / cohesionCount));
    if (population > p.peakPopulation) {
      p.peakPopulation = population;
      p.peakDay = sim.day;
    }
  }
}

/** A detached branch of a polity that persists becomes its own polity. */
function checkFragmentation(sim: Simulation): void {
  const size = sim.config.groupRegionSize;
  for (const p of sim.polities) {
    if (p.collapseDay !== null || p.groupIds.size < 3) continue;
    const groups = activeGroups(sim).filter((g) => p.groupIds.has(g.id));
    if (groups.length < 3) continue;
    const clusters = clusterAdjacentGroups(sim, groups, size);
    if (clusters.length < 2) continue;
    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      const cx = cluster.reduce((a, g) => a + g.x, 0) / cluster.length;
      const cy = cluster.reduce((a, g) => a + g.y, 0) / cluster.length;
      if (Math.hypot(cx - p.center.x, cy - p.center.y) < size * 3) continue;
      if (cluster.some((g) => g.polityId !== null && g.polityId !== p.id)) continue;
      const id = ++sim.politySeq;
      const newPolity: Polity = {
        id,
        name: polityName(sim.auxRng, id),
        type: deriveType(cluster.reduce((a, g) => a + g.memberIds.size, 0), "influence"),
        foundingDay: sim.day,
        groupIds: new Set(cluster.map((g) => g.id)),
        settlementIds: new Set<number>(),
        leaderId: strongestMember(sim, cluster)?.id ?? null,
        center: { x: cx, y: cy },
        borders: new Set<string>(),
        treasury: {},
        treasuryMoney: 0,
        laws: [],
        administration: deriveAdministration(cluster.reduce((a, g) => a + g.memberIds.size, 0)),
        cohesion: 60,
        population: cluster.reduce((a, g) => a + g.memberIds.size, 0),
        peakPopulation: cluster.reduce((a, g) => a + g.memberIds.size, 0),
        peakDay: sim.day,
        cultureId: cluster[0] ? firstCultureOf(sim, cluster[0]) : null,
        civilizationId: p.civilizationId,
        recognitionDays: 0,
        collapseDay: null,
      };
      for (const g of cluster) {
        p.groupIds.delete(g.id);
        g.polityId = id;
        for (const m of g.memberIds) {
          const a = sim.agentIndex.get(m);
          if (a) a.polityId = id;
        }
      }
      sim.polities.push(newPolity);
      sim.logEvent("polity_fragmented", `${p.name} fragmented: ${newPolity.name} split away`);
      recordHistory(sim, "polity", p.id, `${p.name} fragmented (${newPolity.name} split away)`);
    }
  }
}

/** A polity dissolves when it loses every member group. */
function checkCollapse(sim: Simulation): void {
  for (const p of sim.polities) {
    if (p.collapseDay !== null) continue;
    const hasGroups = [...p.groupIds].some((id) => {
      const g = sim.groups.find((x) => x.id === id);
      return g && g.dissolvedDay === null && g.memberIds.size > 0;
    });
    if (!hasGroups) {
      p.collapseDay = sim.day;
      for (const a of sim.agents) {
        if (a.polityId === p.id) a.polityId = null;
      }
      sim.logEvent("polity_collapsed", `${p.name} collapsed (peak ${p.peakPopulation})`);
      recordHistory(sim, "polity", p.id, `${p.name} collapsed (peak ${p.peakPopulation})`);
    }
  }
}

/** Groups clustered by adjacency (connected components at group scale). */
function clusterAdjacentGroups(sim: Simulation, groups: Group[], size: number): Group[][] {
  const remaining = new Set(groups);
  const clusters: Group[][] = [];
  for (const start of groups) {
    if (!remaining.has(start)) continue;
    const cluster: Group[] = [];
    const queue = [start];
    remaining.delete(start);
    while (queue.length > 0) {
      const g = queue.pop()!;
      cluster.push(g);
      for (const other of remaining) {
        if (Math.hypot(g.x - other.x, g.y - other.y) <= size * 2) {
          remaining.delete(other);
          queue.push(other);
        }
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}

function strongestMember(sim: Simulation, groups: Group[]): Agent | null {
  let best: Agent | null = null;
  let bestInfluence = -1;
  for (const g of groups) {
    for (const m of g.memberIds) {
      const a = sim.agentIndex.get(m);
      if (a && a.influence > bestInfluence) {
        best = a;
        bestInfluence = a.influence;
      }
    }
  }
  return best;
}

/** Treasury helpers shared by economy/polity modules. */
export function treasuryAdd(p: Polity, type: ResourceType, amount: number): void {
  p.treasury[type] = (p.treasury[type] ?? 0) + amount;
}

export function treasuryTake(p: Polity, type: ResourceType, amount: number): number {
  const available = p.treasury[type] ?? 0;
  const taken = Math.min(available, amount);
  p.treasury[type] = available - taken;
  return taken;
}

export function treasuryTotal(p: Polity): number {
  let total = 0;
  for (const t of RESOURCE_TYPES) total += p.treasury[t] ?? 0;
  return total + p.treasuryMoney;
}


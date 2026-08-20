/**
 * civilization.ts — Phase 7: Civilizations.
 *
 * A civilization is NEVER created by a scripted rule ("population > N").
 * It is a *recognition* that many strands of society have woven together in
 * one place for a long time: a shared language, a shared culture, political
 * integration, trade, institutions, knowledge and territory — in combination.
 *
 * A civilization is recognised when enough of those signals align in a
 * region and a persistent population cluster has formed there. It grows,
 * fragments (a distant branch with its own culture splits off) and can
 * collapse (no living members left) — and collapse is not the end of the
 * people; a new civilization can later be recognised from new combinations.
 */

import type { Simulation } from "./simulation.ts";
import type { Group } from "./groups.ts";
import type { Settlement } from "./settlements.ts";
import { regionKeyOf, regionCenter } from "./regions.ts";
import { recordHistory } from "./history.ts";

export interface Civilization {
  id: number;
  name: string;
  foundingDay: number;
  /** Cultures carried by the civilization's people. */
  cultureIds: Set<number>;
  /** Languages spoken by the civilization's people. */
  languageIds: Set<number>;
  groupIds: Set<number>;
  settlementIds: Set<number>;
  polityIds: Set<number>;
  center: { x: number; y: number };
  population: number;
  peakPopulation: number;
  peakDay: number;
  /** Day the civilization collapsed (no living members), or null. */
  collapseDay: number | null;
  history: { day: number; type: "founded" | "expanded" | "fragmented" | "collapsed"; message: string }[];
}

const NAME_PARTS = ["Dawn", "Stone", "Green", "River", "High", "Old", "Sun", "Deep", "Golden", "Wild"];

function civilizationName(rng: () => number, cultureName: string | undefined): string {
  const part = NAME_PARTS[Math.floor(rng() * NAME_PARTS.length)];
  return `${part} ${cultureName ?? "People"} Civilization`;
}

/** The daily Phase-7 step, run after settlements have been updated. */
export function civilizationDailyPhase(sim: Simulation): void {
  if (sim.config.civilizationEnabled !== 1) return;
  pruneMembers(sim);
  assignNewMembers(sim);
  detectCivilizations(sim);
  updateCivilizations(sim);
  checkFragmentation(sim);
  checkCollapse(sim);
}

/** The region scale used for civilisation recognition (the coarsest view). */
function civSize(sim: Simulation): number {
  return Math.max(sim.config.groupRegionSize, sim.config.settlementRegionSize);
}

function activeGroups(sim: Simulation): Group[] {
  return sim.groups.filter((g) => g.dissolvedDay === null && g.memberIds.size > 0);
}

/** Removes dissolved groups/settlements/collapsed polities from membership. */
function pruneMembers(sim: Simulation): void {
  for (const civ of sim.civilizations) {
    if (civ.collapseDay !== null) continue;
    for (const id of civ.groupIds) {
      const g = sim.groups.find((x) => x.id === id);
      if (!g || g.dissolvedDay !== null) civ.groupIds.delete(id);
    }
    for (const id of civ.settlementIds) {
      const s = sim.settlements.find((x) => x.id === id);
      if (!s || s.dissolvedDay !== null) civ.settlementIds.delete(id);
    }
    for (const id of civ.polityIds) {
      const p = sim.polities.find((x) => x.id === id);
      if (!p || p.collapseDay !== null) civ.polityIds.delete(id);
    }
  }
}

/**
 * Groups and settlements that form inside a civilisation's covered region
 * join it, so a civilisation's population grows as society grows around it.
 */
function assignNewMembers(sim: Simulation): void {
  const size = civSize(sim);
  const coverage = new Map<string, Civilization>();
  for (const civ of sim.civilizations) {
    if (civ.collapseDay !== null) continue;
    for (const id of civ.groupIds) {
      const g = sim.groups.find((x) => x.id === id);
      if (!g || g.dissolvedDay !== null) continue;
      coverage.set(regionKeyOf(g.x, g.y, size), civ);
    }
  }
  for (const g of activeGroups(sim)) {
    if (g.civilizationId !== null) continue;
    const civ = coverage.get(regionKeyOf(g.x, g.y, size));
    if (!civ) continue;
    g.civilizationId = civ.id;
    civ.groupIds.add(g.id);
    for (const m of g.memberIds) {
      const a = sim.agentIndex.get(m);
      if (a) a.civilizationId = civ.id;
    }
  }
  for (const s of sim.settlements) {
    if (s.dissolvedDay !== null || s.civilizationId !== null) continue;
    const civ = coverage.get(regionKeyOf(s.x, s.y, size));
    if (!civ) continue;
    s.civilizationId = civ.id;
    civ.settlementIds.add(s.id);
  }
}

interface RegionSignals {
  groups: Group[];
  settlements: Settlement[];
  cultures: Set<number>;
  languages: Set<number>;
  polities: Set<number>;
  agents: number;
  knowledge: number;
  infrastructure: number;
}

function collectSignals(sim: Simulation, size: number): Map<string, RegionSignals> {
  const out = new Map<string, RegionSignals>();
  const get = (key: string): RegionSignals => {
    let s = out.get(key);
    if (!s) {
      s = { groups: [], settlements: [], cultures: new Set(), languages: new Set(), polities: new Set(), agents: 0, knowledge: 0, infrastructure: 0 };
      out.set(key, s);
    }
    return s;
  };

  for (const g of activeGroups(sim)) {
    const key = regionKeyOf(g.x, g.y, size);
    const sig = get(key);
    sig.groups.push(g);
    sig.agents += g.memberIds.size;
    for (const m of g.memberIds) {
      const a = sim.agentIndex.get(m);
      if (!a) continue;
      if (a.cultureId !== null) sig.cultures.add(a.cultureId);
      for (const l of a.languages) sig.languages.add(l);
      if (a.polityId !== null) sig.polities.add(a.polityId);
      if (a.knowledge.size > 0 || a.technologies.size > 0) sig.knowledge++;
      if (a.science.size > 0) sig.knowledge++;
    }
  }
  for (const s of sim.settlements) {
    if (s.dissolvedDay !== null) continue;
    const sig = get(regionKeyOf(s.x, s.y, size));
    sig.settlements.push(s);
    sig.agents += s.population;
  }
  for (const inf of sim.infrastructure) {
    if (inf.dissolvedDay !== null) continue;
    get(regionKeyOf(inf.x, inf.y, size)).infrastructure++;
  }
  return out;
}

/**
 * A civilisation forms when at least four different strands of society are
 * present and persistent in one region — never from any single trigger.
 */
function detectCivilizations(sim: Simulation): void {
  const size = civSize(sim);
  const signals = collectSignals(sim, size);
  for (const [key, sig] of signals) {
    if (sig.groups.length === 0 && sig.settlements.length === 0) continue;
    let score = 0;
    if (sig.cultures.size > 0) score++;
    if (sig.languages.size > 0) score++;
    if (sig.polities.size > 0) score++;
    if (sig.groups.length >= 2 || sig.settlements.length >= 1) score++;
    if (sig.knowledge >= 3) score++;
    if (sig.infrastructure > 0) score++;
    if (score < 4) continue;

    // Does an active civilisation already cover this region?
    const center = regionCenter(key, size);
    const covered = sim.civilizations.some(
      (civ) => civ.collapseDay === null && Math.hypot(civ.center.x - center.x, civ.center.y - center.y) < size,
    );
    if (covered) continue;

    const id = ++sim.civilizationSeq;
    const cultureId = sig.cultures.size > 0 ? [...sig.cultures][0]! : undefined;
    const cultureName = cultureId !== undefined ? sim.cultures.find((c) => c.id === cultureId)?.name : undefined;
    const civ: Civilization = {
      id,
      name: civilizationName(sim.auxRng, cultureName),
      foundingDay: sim.day,
      cultureIds: sig.cultures,
      languageIds: sig.languages,
      groupIds: new Set(sig.groups.map((g) => g.id)),
      settlementIds: new Set(sig.settlements.map((s) => s.id)),
      polityIds: sig.polities,
      center,
      population: sig.agents,
      peakPopulation: sig.agents,
      peakDay: sim.day,
      collapseDay: null,
      history: [{ day: sim.day, type: "founded", message: `${sig.agents} people recognised as one civilization` }],
    };
    for (const g of sig.groups) g.civilizationId = id;
    for (const s of sig.settlements) s.civilizationId = id;
    for (const p of sig.polities) {
      const polity = sim.polities.find((x) => x.id === p);
      if (polity && polity.civilizationId === null) polity.civilizationId = id;
    }
    for (const m of sig.groups) {
      for (const mid of m.memberIds) {
        const a = sim.agentIndex.get(mid);
        if (a) a.civilizationId = id;
      }
    }
    sim.civilizations.push(civ);
    sim.logEvent("civilization_founded", `${civ.name} was recognised (${civ.population} people, ${score} strands of society)`);
    recordHistory(sim, "civilization", id, `${civ.name} founded by ${civ.population} people`);
  }
}

/** Recompute population, centre and expansion milestones for every civilization. */
function updateCivilizations(sim: Simulation): void {
  for (const civ of sim.civilizations) {
    if (civ.collapseDay !== null) continue;
    let population = 0;
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (const id of civ.groupIds) {
      const g = sim.groups.find((x) => x.id === id);
      if (!g || g.dissolvedDay !== null) continue;
      population += g.memberIds.size;
      sx += g.x * g.memberIds.size;
      sy += g.y * g.memberIds.size;
      n += g.memberIds.size;
    }
    for (const id of civ.settlementIds) {
      const s = sim.settlements.find((x) => x.id === id);
      if (!s || s.dissolvedDay !== null) continue;
      population += s.population;
      sx += s.x * s.population;
      sy += s.y * s.population;
      n += s.population;
    }
    if (n === 0) continue;
    civ.population = population;
    civ.center = { x: sx / n, y: sy / n };
    if (population > civ.peakPopulation) {
      const grewBy = population / civ.peakPopulation;
      civ.peakPopulation = population;
      civ.peakDay = sim.day;
      if (grewBy >= 1.15) {
        civ.history.push({ day: sim.day, type: "expanded", message: `Population grew to ${population}` });
        sim.logEvent("civilization_expanded", `${civ.name} grew to ${population} people`);
        recordHistory(sim, "civilization", civ.id, `${civ.name} expanded to ${population} people`);
      }
    }
  }
}

/** A distant branch of a civilization that keeps its own culture becomes a new civilization. */
function checkFragmentation(sim: Simulation): void {
  const size = civSize(sim);
  for (const civ of sim.civilizations) {
    if (civ.collapseDay !== null || civ.groupIds.size < 3) continue;
    const groups = activeGroups(sim).filter((g) => civ.groupIds.has(g.id));
    if (groups.length < 3) continue;
    const clusters = clusterGroups(groups, size);
    if (clusters.length < 2) continue;
    for (const cluster of clusters) {
      if (cluster.length < 2) continue;
      const cx = cluster.reduce((a, g) => a + g.x, 0) / cluster.length;
      const cy = cluster.reduce((a, g) => a + g.y, 0) / cluster.length;
      const distToCenter = Math.hypot(cx - civ.center.x, cy - civ.center.y);
      if (distToCenter < size * 1.5) continue;
      const already = cluster.some((g) => g.civilizationId !== null && g.civilizationId !== civ.id);
      if (already) continue;

      const id = ++sim.civilizationSeq;
      const cultureIds = new Set<number>();
      const languageIds = new Set<number>();
      const polityIds = new Set<number>();
      for (const g of cluster) {
        for (const m of g.memberIds) {
          const a = sim.agentIndex.get(m);
          if (!a) continue;
          if (a.cultureId !== null) cultureIds.add(a.cultureId);
          for (const l of a.languages) languageIds.add(l);
          if (a.polityId !== null) polityIds.add(a.polityId);
        }
      }
      const newCiv: Civilization = {
        id,
        name: civilizationName(sim.auxRng, sim.cultures.find((c) => c.id === [...cultureIds][0])?.name),
        foundingDay: sim.day,
        cultureIds,
        languageIds,
        groupIds: new Set(cluster.map((g) => g.id)),
        settlementIds: new Set<number>(),
        polityIds,
        center: { x: cx, y: cy },
        population: cluster.reduce((a, g) => a + g.memberIds.size, 0),
        peakPopulation: cluster.reduce((a, g) => a + g.memberIds.size, 0),
        peakDay: sim.day,
        collapseDay: null,
        history: [{ day: sim.day, type: "founded", message: "Split from " + civ.name }],
      };
      for (const g of cluster) {
        civ.groupIds.delete(g.id);
        g.civilizationId = id;
        for (const m of g.memberIds) {
          const a = sim.agentIndex.get(m);
          if (a) a.civilizationId = id;
        }
      }
      sim.civilizations.push(newCiv);
      civ.history.push({ day: sim.day, type: "fragmented", message: `${newCiv.name} split away` });
      sim.logEvent("civilization_fragmented", `${civ.name} fragmented: ${newCiv.name} split away`);
      recordHistory(sim, "civilization", civ.id, `${civ.name} fragmented (${newCiv.name} split away)`);
    }
  }
}

/** A civilization collapses when it has no living members left. */
function checkCollapse(sim: Simulation): void {
  for (const civ of sim.civilizations) {
    if (civ.collapseDay !== null) continue;
    const hasGroups = civ.groupIds.size > 0;
    const hasSettlements = civ.settlementIds.size > 0;
    if (!hasGroups && !hasSettlements) {
      civ.collapseDay = sim.day;
      sim.logEvent("civilization_collapsed", `${civ.name} collapsed after ${sim.day - civ.foundingDay} days`);
      recordHistory(sim, "civilization", civ.id, `${civ.name} collapsed (peak ${civ.peakPopulation})`);
    }
  }
}

/** Groups clustered by adjacency at the civilisation scale (connected components). */
function clusterGroups(groups: Group[], size: number): Group[][] {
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
        if (Math.hypot(g.x - other.x, g.y - other.y) <= size) {
          remaining.delete(other);
          queue.push(other);
        }
      }
    }
    clusters.push(cluster);
  }
  return clusters;
}


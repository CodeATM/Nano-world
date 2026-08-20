/**
 * history.ts — Phase 10: Deep history.
 *
 * The world keeps its own history, entirely from real events. A timeline of
 * significant happenings, historical figures (people of real lasting
 * importance — leaders, scientists, the very wealthy — never random picks),
 * lineages and dynasties, causal event chains, periodic world snapshots for
 * time travel, analytics series, world comparison and world archiving.
 * History never invents anything: every entry traces back to something the
 * simulation actually did.
 */

import type { Simulation } from "./simulation.ts";

export interface HistoryEntry {
  id: number;
  day: number;
  year: number;
  type: string;
  entityId: number;
  message: string;
}

export interface HistoricalFigure {
  agentId: number;
  name: string;
  birthDay: number;
  deathDay: number | null;
  achievements: string[];
  peakInfluence: number;
  roles: string[];
  dynastyId: number | null;
}

export interface WorldSnapshot {
  day: number;
  year: number;
  population: number;
  settlements: number;
  groups: number;
  polities: number;
  civilizations: number;
  cultures: number;
  beliefs: number;
  currencies: number;
  activeWars: number;
  knowledge: number;
  technologies: number;
  science: number;
  food: number;
  languages: number;
  topSettlements: { id: number; classification: string; population: number }[];
  topCivilizations: { id: number; name: string; population: number }[];
}

let historyId = 0;

/** Records a history-worthy event. Called by the Phase 7-10 modules. */
export function recordHistory(sim: Simulation, type: string, entityId: number, message: string): void {
  if (sim.config.historyEnabled !== 1) return;
  sim.history.push({
    id: ++historyId,
    day: sim.day,
    year: sim.year,
    type,
    entityId,
    message,
  });
}

/** The daily Phase-10 step. */
export function historyDailyPhase(sim: Simulation): void {
  if (sim.config.historyEnabled !== 1) return;
  recordFigures(sim);
  takeSnapshots(sim);
}

/** Recognised figures: people of real lasting importance. */
function recordFigures(sim: Simulation): void {
  const known = new Set(sim.figures.map((f) => f.agentId));
  for (const a of sim.agents) {
    if (a.alive || known.has(a.id)) continue;
    const important =
      a.influence >= 30 || a.wealth >= 80 || a.science.size > 0 || sim.polities.some((p) => p.leaderId === a.id);
    if (!important) continue;
    const roles: string[] = [];
    if (sim.polities.some((p) => p.leaderId === a.id)) roles.push("ruler");
    if (a.science.size > 0) roles.push("scholar");
    if (a.wealth >= 80) roles.push("magnate");
    const achievements: string[] = [];
    if (a.science.size > 0) achievements.push(`advanced ${[...a.science].join(", ")}`);
    const dynasty = sim.dynasties.find((d) => d.memberIds.has(a.id));
    sim.figures.push({
      agentId: a.id,
      name: a.describe(),
      birthDay: a.birthDay,
      deathDay: sim.day,
      achievements,
      peakInfluence: Math.round(a.influence),
      roles,
      dynastyId: dynasty?.id ?? null,
    });
  }
}

function takeSnapshots(sim: Simulation): void {
  const interval = Math.max(1, sim.config.historySnapshotIntervalYears) * sim.config.daysPerYear;
  if (sim.day - sim.lastSnapshotDay < interval) return;
  sim.lastSnapshotDay = sim.day;
  const activeCivs = sim.civilizations.filter((c) => c.collapseDay === null);
  const snapshot: WorldSnapshot = {
    day: sim.day,
    year: sim.year,
    population: sim.agents.filter((a) => a.alive).length,
    settlements: sim.settlements.filter((s) => s.dissolvedDay === null).length,
    groups: sim.groups.filter((g) => g.dissolvedDay === null).length,
    polities: sim.polities.filter((p) => p.collapseDay === null).length,
    civilizations: activeCivs.length,
    cultures: sim.cultures.length,
    beliefs: sim.beliefs.length,
    currencies: sim.currencies.length,
    activeWars: sim.wars.filter((w) => w.endDay === null).length,
    knowledge: sim.agents.filter((a) => a.alive && a.knowledge.size > 0).length,
    technologies: sim.agents.filter((a) => a.alive && a.technologies.size > 0).length,
    science: sim.agents.filter((a) => a.alive && a.science.size > 0).length,
    food: Math.round(sim.world.totalFood()),
    languages: sim.languages.length,
    topSettlements: [...sim.settlements]
      .filter((s) => s.dissolvedDay === null)
      .sort((a, b) => b.population - a.population)
      .slice(0, 5)
      .map((s) => ({ id: s.id, classification: s.classification, population: s.population })),
    topCivilizations: activeCivs
      .sort((a, b) => b.population - a.population)
      .slice(0, 5)
      .map((c) => ({ id: c.id, name: c.name, population: c.population })),
  };
  sim.historySnapshots.push(snapshot);
}

/** Follow an event's causal chain back through relatedEventId links. */
export function eventChain(sim: Simulation, eventId: number): { id: number; day: number; type: string; message: string }[] {
  const chain: { id: number; day: number; type: string; message: string }[] = [];
  let current = sim.eventRecords.find((e) => e.id === eventId);
  while (current !== undefined) {
    chain.unshift({ id: current.id, day: current.day, type: current.type, message: current.message });
    if (current.relatedEventId === undefined) break;
    const next = sim.eventRecords.find((e) => e.id === current!.relatedEventId);
    if (next === undefined) break;
    current = next;
  }
  return chain;
}

/** Yearly analytics series across the whole world, from real data. */
export function worldAnalytics(sim: Simulation): {
  year: number[];
  population: number[];
  births: number[];
  deaths: number[];
  groups: number[];
  polities: number[];
  civilizations: number[];
  wars: number[];
  knowledge: number[];
  technologies: number[];
  science: number[];
  cultures: number[];
  currencies: number[];
  food: number[];
} {
  const year = new Map<number, { population: number; births: number; deaths: number; groups: number; polities: number; civilizations: number; wars: number; knowledge: number; technologies: number; science: number; cultures: number; currencies: number; food: number }>();
  for (const row of sim.dailyLog) {
    const y = row.year;
    const entry = year.get(y) ?? { population: 0, births: 0, deaths: 0, groups: 0, polities: 0, civilizations: 0, wars: 0, knowledge: 0, technologies: 0, science: 0, cultures: 0, currencies: 0, food: 0 };
    entry.population = row.population;
    entry.births += row.birthsToday;
    entry.deaths += row.deathsToday;
    entry.groups = row.groups ?? 0;
    entry.knowledge = row.knowledge ?? 0;
    entry.technologies = row.technologies ?? 0;
    year.set(y, entry);
  }
  for (const p of sim.polities) {
    const y = Math.floor(p.foundingDay / sim.config.daysPerYear);
    const entry = year.get(y);
    if (entry) entry.polities++;
  }
  for (const c of sim.civilizations) {
    const y = Math.floor(c.foundingDay / sim.config.daysPerYear);
    const entry = year.get(y);
    if (entry) entry.civilizations++;
  }
  for (const w of sim.wars) {
    const y = Math.floor(w.startDay / sim.config.daysPerYear);
    const entry = year.get(y);
    if (entry) entry.wars++;
  }
  for (const s of sim.scienceFindings) {
    const y = Math.floor(s.discoveredDay / sim.config.daysPerYear);
    const entry = year.get(y);
    if (entry) entry.science++;
  }
  for (const c of sim.cultures) {
    const y = Math.floor(c.foundingDay / sim.config.daysPerYear);
    const entry = year.get(y);
    if (entry) entry.cultures++;
  }
  for (const cur of sim.currencies) {
    const y = Math.floor(cur.mintedDay / sim.config.daysPerYear);
    const entry = year.get(y);
    if (entry) entry.currencies++;
  }
  const sorted = [...year.entries()].sort((a, b) => a[0] - b[0]);
  const series = sorted.map(([, e]) => e);
  return {
    year: sorted.map(([y]) => y),
    population: series.map((e) => e.population),
    births: series.map((e) => e.births),
    deaths: series.map((e) => e.deaths),
    groups: series.map((e) => e.groups),
    polities: series.map((e) => e.polities),
    civilizations: series.map((e) => e.civilizations),
    wars: series.map((e) => e.wars),
    knowledge: series.map((e) => e.knowledge),
    technologies: series.map((e) => e.technologies),
    science: series.map((e) => e.science),
    cultures: series.map((e) => e.cultures),
    currencies: series.map((e) => e.currencies),
    food: series.map((e) => e.food),
  };
}

/** Side-by-side comparison of two worlds (no single "best" — just the facts). */
export function compareWorlds(a: Simulation, b: Simulation): {
  population: [number, number];
  years: [number, number];
  civilizations: [number, number];
  polities: [number, number];
  wars: [number, number];
  knowledge: [number, number];
  technologies: [number, number];
  science: [number, number];
  cultures: [number, number];
  currencies: [number, number];
  figures: [number, number];
} {
  return {
    population: [a.agents.filter((x) => x.alive).length, b.agents.filter((x) => x.alive).length],
    years: [a.year, b.year],
    civilizations: [a.civilizations.length, b.civilizations.length],
    polities: [a.polities.length, b.polities.length],
    wars: [a.wars.length, b.wars.length],
    knowledge: [a.agents.filter((x) => x.alive && x.knowledge.size > 0).length, b.agents.filter((x) => x.alive && x.knowledge.size > 0).length],
    technologies: [a.agents.filter((x) => x.alive && x.technologies.size > 0).length, b.agents.filter((x) => x.alive && x.technologies.size > 0).length],
    science: [a.agents.filter((x) => x.alive && x.science.size > 0).length, b.agents.filter((x) => x.alive && x.science.size > 0).length],
    cultures: [a.cultures.length, b.cultures.length],
    currencies: [a.currencies.length, b.currencies.length],
    figures: [a.figures.length, b.figures.length],
  };
}

/** A reproducible, serialisable archive of a world. */
export function archiveWorld(sim: Simulation): {
  seed: number;
  config: Record<string, number>;
  metadata: { days: number; years: number; births: number; deaths: number };
  stats: { civilizations: number; polities: number; wars: number; cultures: number; beliefs: number; currencies: number; dynasties: number; figures: number; snapshots: number };
  civilizations: { id: number; name: string; foundingDay: number; collapseDay: number | null; peakPopulation: number }[];
  wars: { id: number; cause: string; startDay: number; endDay: number | null; casualties: number; outcome: string | null }[];
  timeline: { day: number; type: string; message: string }[];
  events: { day: number; type: string; message: string }[];
} {
  return {
    seed: sim.config.seed,
    config: { ...(sim.config as unknown as Record<string, number>) },
    metadata: { days: sim.day, years: sim.year, births: sim.totalBirths, deaths: sim.totalDeaths },
    stats: {
      civilizations: sim.civilizations.length,
      polities: sim.polities.length,
      wars: sim.wars.length,
      cultures: sim.cultures.length,
      beliefs: sim.beliefs.length,
      currencies: sim.currencies.length,
      dynasties: sim.dynasties.length,
      figures: sim.figures.length,
      snapshots: sim.historySnapshots.length,
    },
    civilizations: sim.civilizations.map((c) => ({ id: c.id, name: c.name, foundingDay: c.foundingDay, collapseDay: c.collapseDay, peakPopulation: c.peakPopulation })),
    wars: sim.wars.map((w) => ({ id: w.id, cause: w.cause, startDay: w.startDay, endDay: w.endDay, casualties: w.casualties, outcome: w.outcome })),
    timeline: sim.history.map((h) => ({ day: h.day, type: h.type, message: h.message })),
    events: sim.eventRecords.map((e) => ({ day: e.day, type: e.type, message: e.message })),
  };
}
/**
 * language.ts — Communication conventions and language emergence (Phase 5).
 *
 * Not a natural-language model. A "language" here is a set of shared symbols
 * (concept -> symbol mappings) that a community of agents uses to
 * communicate. Symbols are never assigned by the script:
 *
 *   - every agent starts with a private, random vocabulary
 *   - agents who interact repeatedly converge on the symbol of the more
 *     influential speaker (shared conventions emerge from contact)
 *   - agents who stop interacting drift apart (symbols mutate occasionally),
 *     so a language that splits across regions gradually becomes two
 *   - migration, trade and marriage spread symbols, so people may speak
 *     more than one language
 *
 * A language is *detected* (observed, never created) when enough people in
 * a region share the same vocabulary.
 */

import type { Simulation } from "./simulation.ts";
import type { Agent } from "./agent.ts";
import { chance, randomInt } from "./rng.ts";
import { regionKeyOf } from "./regions.ts";

/** The concepts people communicate about. Small and generic. */
export const LANGUAGE_CONCEPTS = [
  "food",
  "water",
  "fire",
  "wood",
  "stone",
  "danger",
  "family",
  "shelter",
  "trade",
] as const;

/** Number of distinct symbols a concept can have. Small space => convergence is possible. */
const SYMBOL_COUNT = 12;
/** Minimum speakers before a shared vocabulary is recognised as a language. */
const MIN_SPEAKERS = 3;
/** Fraction of concepts two vocabularies must share to count as the same language. */
const SAME_LANGUAGE_SIMILARITY = 0.55;
/** Fraction below which a separated subgroup is recognised as a new language. */
const DIVERGENCE_SIMILARITY = 0.4;

export interface Language {
  id: number;
  name: string;
  memberIds: Set<number>;
  /** Coarse region the language is centred on. */
  regionKey: string;
  /** The canonical vocabulary: concept -> symbol (majority). */
  vocabulary: Map<string, string>;
  foundingDay: number;
}

function randomSymbol(rng: () => number): string {
  return `s${randomInt(rng, 0, SYMBOL_COUNT - 1)}`;
}

/** A fresh private vocabulary for a new agent. */
export function freshVocabulary(rng: () => number): Map<string, string> {
  const vocab = new Map<string, string>();
  for (const concept of LANGUAGE_CONCEPTS) vocab.set(concept, randomSymbol(rng));
  return vocab;
}

/** A child inherits a copy of a parent's vocabulary (a shared family tongue). */
export function inheritVocabulary(parent: Agent, rng: () => number): Map<string, string> {
  const vocab = new Map(parent.vocabulary);
  // A tiny chance the child picks up one odd symbol — the seed of divergence.
  if (chance(rng, 0.05)) {
    const concept = LANGUAGE_CONCEPTS[randomInt(rng, 0, LANGUAGE_CONCEPTS.length - 1)]!;
    vocab.set(concept, randomSymbol(rng));
  }
  return vocab;
}

/** Fraction of concepts where two vocabularies agree. */
export function vocabularySimilarity(a: Map<string, string>, b: Map<string, string>): number {
  let shared = 0;
  let matched = 0;
  for (const [concept, symbol] of a) {
    const other = b.get(concept);
    if (other === undefined) continue;
    shared++;
    if (other === symbol) matched++;
  }
  return shared === 0 ? 0 : matched / shared;
}

/**
 * One communication exchange between two interacting agents. With some
 * chance they align one shared symbol, and the less-influential speaker
 * adopts the more-influential speaker's symbol.
 */
export function languageExchange(sim: Simulation, a: Agent, b: Agent): void {
  if (sim.config.languageEnabled !== 1) return;
  if (!chance(sim.rng, sim.config.languageInteractionChancePerDay)) return;
  const shared = [...a.vocabulary.keys()].filter((c) => b.vocabulary.has(c));
  if (shared.length === 0) return;
  const concept = shared[randomInt(sim.rng, 0, shared.length - 1)]!;
  const symbolA = a.vocabulary.get(concept)!;
  const symbolB = b.vocabulary.get(concept)!;
  if (symbolA === symbolB) return;
  // The more influential speaker keeps its word; the other adopts it.
  if (a.influence >= b.influence) b.vocabulary.set(concept, symbolA);
  else a.vocabulary.set(concept, symbolB);
}

/** Fingerprint of a vocabulary for grouping: sorted "concept:symbol" pairs. */
function fingerprint(vocab: Map<string, string>): string {
  return [...vocab.entries()]
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([c, s]) => `${c}:${s}`)
    .join("|");
}

/** The daily language phase: detect languages, drift the isolated, spread. */
export function languageDailyPhase(sim: Simulation): void {
  if (sim.config.languageEnabled !== 1) return;

  const size = sim.config.weatherRegionSize;
  // Group living agents by region then by fingerprint.
  const clusters = new Map<string, Agent[]>();
  for (const agent of sim.agents) {
    if (!agent.alive) continue;
    const key = `${regionKeyOf(agent.x, agent.y, size)}|${fingerprint(agent.vocabulary)}`;
    let list = clusters.get(key);
    if (!list) {
      list = [];
      clusters.set(key, list);
    }
    list.push(agent);
  }

  // Every live language's members must still match its vocabulary.
  const active = sim.languages.filter((l) => l.memberIds.size >= 0);
  for (const lang of active) {
    const members = [...lang.memberIds]
      .map((id) => sim.agents[id])
      .filter((a) => a && a.alive);
    const stillMatch = members.filter((a) => {
      const sim2 = vocabularySimilarity(a.vocabulary, lang.vocabulary);
      return sim2 >= SAME_LANGUAGE_SIMILARITY;
    });
    lang.memberIds = new Set(stillMatch.map((a) => a.id));
  }

  // Detect languages from the clusters that are big enough.
  for (const [key, agents] of clusters) {
    if (agents.length < MIN_SPEAKERS) continue;
    const [regionKey] = key.split("|");
    const vocab = majorityVocabulary(agents);
    const existing = sim.languages.find(
      (l) =>
        l.regionKey === regionKey &&
        vocabularySimilarity(l.vocabulary, vocab) >= SAME_LANGUAGE_SIMILARITY,
    );
    if (existing) {
      for (const a of agents) {
        existing.memberIds.add(a.id);
        a.languages.add(existing.id);
      }
    } else {
      const lang: Language = {
        id: ++sim.languageSeq,
        name: `Language #${sim.languageSeq}`,
        memberIds: new Set(agents.map((a) => a.id)),
        regionKey: regionKey!,
        vocabulary: vocab,
        foundingDay: sim.day,
      };
      sim.languages.push(lang);
      for (const a of agents) a.languages.add(lang.id);
      sim.logEvent("language_formed", `A language took shape among ${agents.length} people`, undefined, lang.id);
    }
  }

  // Newborns without a language are added to the nearest local one.
  for (const agent of sim.agents) {
    if (!agent.alive || agent.languages.size > 0) continue;
    const key = `${regionKeyOf(agent.x, agent.y, size)}|${fingerprint(agent.vocabulary)}`;
    const nearby = clusters.get(key);
    if (!nearby) continue;
    const lang = sim.languages.find(
      (l) => l.regionKey === key.split("|")[0] && vocabularySimilarity(l.vocabulary, agent.vocabulary) >= SAME_LANGUAGE_SIMILARITY,
    );
    if (lang) {
      lang.memberIds.add(agent.id);
      agent.languages.add(lang.id);
    }
  }

  driftIsolatedLanguages(sim);
}

/** Majority symbol per concept across a group of agents. */
function majorityVocabulary(agents: Agent[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  for (const agent of agents) {
    for (const [concept, symbol] of agent.vocabulary) {
      let bySymbol = counts.get(concept);
      if (!bySymbol) {
        bySymbol = new Map();
        counts.set(concept, bySymbol);
      }
      bySymbol.set(symbol, (bySymbol.get(symbol) ?? 0) + 1);
    }
  }
  const out = new Map<string, string>();
  for (const [concept, bySymbol] of counts) {
    let best = "";
    let bestCount = 0;
    for (const [symbol, count] of bySymbol) {
      if (count > bestCount) {
        bestCount = count;
        best = symbol;
      }
    }
    out.set(concept, best);
  }
  return out;
}

/**
 * Slowly drift the vocabularies of geographically isolated languages, and
 * detect when a language has split into two. Called from the yearly phase.
 */
function driftIsolatedLanguages(sim: Simulation): void {
  const size = sim.config.weatherRegionSize;
  for (const lang of [...sim.languages]) {
    const members = [...lang.memberIds].map((id) => sim.agents[id]).filter((a) => a && a.alive);
    if (members.length === 0) continue;
    const regions = new Set(members.map((a) => regionKeyOf(a.x, a.y, size)));
    if (regions.size <= 1) continue;
    // Members are spread out. If subgroups have drifted apart, that is a new language.
    const grouped = new Map<string, Agent[]>();
    for (const m of members) {
      const r = regionKeyOf(m.x, m.y, size);
      let list = grouped.get(r);
      if (!list) {
        list = [];
        grouped.set(r, list);
      }
      list.push(m);
    }
    for (const [region, subgroup] of grouped) {
      if (subgroup.length < MIN_SPEAKERS) continue;
      if (vocabularySimilarity(majorityVocabulary(subgroup), lang.vocabulary) < DIVERGENCE_SIMILARITY) {
        const isNew = !sim.languages.some(
          (l) =>
            l !== lang &&
            l.regionKey === region &&
            vocabularySimilarity(l.vocabulary, majorityVocabulary(subgroup)) >= SAME_LANGUAGE_SIMILARITY,
        );
        if (isNew) {
          const newLang: Language = {
            id: ++sim.languageSeq,
            name: `Language #${sim.languageSeq}`,
            memberIds: new Set(subgroup.map((a) => a.id)),
            regionKey: region,
            vocabulary: majorityVocabulary(subgroup),
            foundingDay: sim.day,
          };
          sim.languages.push(newLang);
          for (const a of subgroup) a.languages.add(newLang.id);
          sim.logEvent(
            "language_diverged",
            `${lang.name} diverged: a distinct language formed in ${region}`,
            undefined,
            newLang.id,
          );
        }
      }
    }
  }
}

/** Called once per year: isolated speakers slowly drift their symbols. */
export function yearlyLanguageDrift(sim: Simulation): void {
  if (sim.config.languageEnabled !== 1) return;
  const size = sim.config.weatherRegionSize;
  for (const lang of sim.languages) {
    const members = [...lang.memberIds].map((id) => sim.agents[id]).filter((a) => a && a.alive);
    if (members.length < MIN_SPEAKERS) continue;
    // A language with members spread far apart is more likely to drift.
    const regions = new Set(members.map((a) => regionKeyOf(a.x, a.y, size)));
    const isolation = regions.size > 1 ? 2 : 1;
    const probability = Math.min(1, sim.config.languageDivergenceChancePerYear * isolation);
    if (!chance(sim.rng, probability)) continue;
    for (const m of members) {
      const concept = LANGUAGE_CONCEPTS[randomInt(sim.rng, 0, LANGUAGE_CONCEPTS.length - 1)]!;
      m.vocabulary.set(concept, randomSymbol(sim.rng));
    }
    lang.vocabulary = majorityVocabulary(members);
  }
}

/** An agent adopts symbols from a language it is exposed to (spread). */
export function languageSpread(sim: Simulation, agent: Agent, other: Agent): void {
  if (sim.config.languageEnabled !== 1) return;
  if (!chance(sim.rng, sim.config.languageSpreadChancePerDay)) return;
  for (const [concept, symbol] of other.vocabulary) {
    if (chance(sim.rng, 0.3)) agent.vocabulary.set(concept, symbol);
  }
}
/**
 * stats.ts — Aggregate statistics and human-readable formatting.
 *
 * This is how we *observe* the simulation without watching every tick.
 * One summary row is produced at the end of every day; individual agents
 * can be inspected on demand for debugging.
 */

import type { Config } from "./config.ts";
import type { Agent } from "./agent.ts";
import type { World } from "./world.ts";

/** One day's summary. This is also the unit of the daily log. */
export interface DayRow {
  day: number;
  year: number;
  population: number;
  living: number;
  dead: number;
  avgAge: number;
  avgHealth: number;
  avgHunger: number;
  avgEnergy: number;
  sick: number;
  availableFood: number;
  birthsToday: number;
  deathsToday: number;
  mealsToday: number;
  children: number;
  adults: number;
  elders: number;
  partners: number;
  avgRelationshipStrength: number;
  avgFamilySize: number;
  avgChildren: number;
  generations: number;
  // ---- Phase 3 -------------------------------------------------------------
  /** Total wood remaining in the world (resource nodes). */
  wood: number;
  /** Total stone remaining in the world (resource nodes). */
  stone: number;
  /** Trades completed today. */
  tradesToday: number;
  /** Migration decisions made today. */
  migrationsToday: number;
  /** Currently active settlements. */
  settlements: number;
  // ---- Phase 4 -------------------------------------------------------------
  /** Currently active groups. */
  groups: number;
  /** Active (unresolved) conflicts. */
  conflictCount: number;
  // ---- Phase 5 -------------------------------------------------------------
  /** Languages that have ever taken shape. */
  languages: number;
  /** Distinct knowledge concepts held by anyone alive. */
  knowledge: number;
  /** Distinct technologies held by anyone alive. */
  technologies: number;
  // ---- Phase 6 -------------------------------------------------------------
  /** People currently ill with a disease. */
  infected: number;
  /** Active disasters right now. */
  disasters: number;
  // ---- Phase 7-10 ----------------------------------------------------------
  /** Civilizations recognised so far (all time). */
  civilizations: number;
  /** Polities ever recognised. */
  polities: number;
  /** Wars ever fought. */
  wars: number;
  /** Cultures that ever emerged. */
  cultures: number;
  /** Belief systems that ever emerged. */
  beliefs: number;
  /** Currencies ever minted. */
  currencies: number;
  /** Schools founded (ever). */
  schools: number;
  /** Science findings ever recorded. */
  scienceFindings: number;
  /** Dynasties ever founded. */
  dynasties: number;
  /** Historical figures ever remembered. */
  figures: number;
}

/** Phase 3 daily aggregates passed into computeStats by the simulation. */
export interface Phase3DayStats {
  wood: number;
  stone: number;
  tradesToday: number;
  migrationsToday: number;
  settlements: number;
}

/** Phase 4-6 daily aggregates passed into computeStats by the simulation. */
export interface Phase46DayStats {
  groups: number;
  conflictCount: number;
  languages: number;
  knowledge: number;
  technologies: number;
  infected: number;
  disasters: number;
  // ---- Phase 7-10 ----------------------------------------------------------
  civilizations: number;
  polities: number;
  wars: number;
  cultures: number;
  beliefs: number;
  currencies: number;
  schools: number;
  scienceFindings: number;
  dynasties: number;
  figures: number;
}

/**
 * Computes the end-of-day summary from the world and its people.
 * Averages are over LIVING people only, so a dying population stays legible.
 */
export function computeStats(
  world: World,
  agents: Agent[],
  day: number,
  year: number,
  birthsToday: number,
  deathsToday: number,
  mealsToday: number,
  config: Config,
  phase3: Phase3DayStats = { wood: 0, stone: 0, tradesToday: 0, migrationsToday: 0, settlements: 0 },
  phase46: Phase46DayStats = { groups: 0, conflictCount: 0, languages: 0, knowledge: 0, technologies: 0, infected: 0, disasters: 0, civilizations: 0, polities: 0, wars: 0, cultures: 0, beliefs: 0, currencies: 0, schools: 0, scienceFindings: 0, dynasties: 0, figures: 0 },
): DayRow {
  const living = agents.filter((a) => a.alive);
  const avg = (pick: (a: Agent) => number) =>
    living.length === 0 ? 0 : living.reduce((sum, a) => sum + pick(a), 0) / living.length;

  const adults = living.filter((a) => a.isAdult(config));
  const allRelStrengths = living.flatMap((a) => a.relationships.map((r) => r.strength));
  const avgRel = allRelStrengths.length
    ? allRelStrengths.reduce((sum, s) => sum + s, 0) / allRelStrengths.length
    : 0;

  return {
    day,
    year,
    population: agents.length,
    living: living.length,
    dead: agents.length - living.length,
    avgAge: avg((a) => a.age),
    avgHealth: avg((a) => a.health),
    avgHunger: avg((a) => a.hunger),
    avgEnergy: avg((a) => a.energy),
    sick: living.filter((a) => a.sick).length,
    availableFood: world.totalFood(),
    birthsToday,
    deathsToday,
    mealsToday,
    children: living.filter((a) => a.isChild(config)).length,
    adults: adults.filter((a) => !a.isElder(config)).length,
    elders: living.filter((a) => a.isElder(config)).length,
    partners: living.filter((a) => a.partner).length,
    avgRelationshipStrength: avgRel,
    avgFamilySize: avg(familySize),
    avgChildren: adults.length
      ? adults.reduce((sum, a) => sum + a.children.length, 0) / adults.length
      : 0,
    generations: living.length ? Math.max(...living.map((a) => a.generation)) : 0,
    wood: phase3.wood,
    stone: phase3.stone,
    tradesToday: phase3.tradesToday,
    migrationsToday: phase3.migrationsToday,
    settlements: phase3.settlements,
    groups: phase46.groups,
    conflictCount: phase46.conflictCount,
    languages: phase46.languages,
    knowledge: phase46.knowledge,
    technologies: phase46.technologies,
    infected: phase46.infected,
    disasters: phase46.disasters,
    civilizations: phase46.civilizations,
    polities: phase46.polities,
    wars: phase46.wars,
    cultures: phase46.cultures,
    beliefs: phase46.beliefs,
    currencies: phase46.currencies,
    schools: phase46.schools,
    scienceFindings: phase46.scienceFindings,
    dynasties: phase46.dynasties,
    figures: phase46.figures,
  };
}

/** Distinct relatives (parents, children, partner, siblings) of an agent. */
function familySize(agent: Agent): number {
  const ids = new Set<number>();
  for (const p of agent.parents) ids.add(p.id);
  for (const c of agent.children) ids.add(c.id);
  if (agent.partner) ids.add(agent.partner.id);
  for (const p of agent.parents) for (const s of p.children) ids.add(s.id);
  return ids.size;
}

/** One compact line per day, suitable for a terminal. */
export function formatDayRow(row: DayRow): string {
  return (
    `Day ${String(row.day).padStart(4)} (yr ${row.year}) | ` +
    `alive ${String(row.living).padStart(3)}/${row.population} | ` +
    `born ${String(row.birthsToday).padStart(2)} | died ${String(row.deathsToday).padStart(2)} | ` +
    `child ${String(row.children).padStart(3)} | adult ${String(row.adults).padStart(3)} | ` +
    `food ${String(row.availableFood).padStart(4)} | sick ${String(row.sick).padStart(2)} | ` +
    `meals ${String(row.mealsToday).padStart(3)}` +
    ` | w${String(row.wood).padStart(3)} s${String(row.stone).padStart(3)}` +
    ` | trades ${String(row.tradesToday).padStart(2)} moves ${String(row.migrationsToday).padStart(2)}` +
    ` | settlements ${String(row.settlements).padStart(2)}` +
    ` | groups ${String(row.groups).padStart(2)} conf ${String(row.conflictCount).padStart(2)}` +
    ` | lang ${String(row.languages).padStart(2)} know ${String(row.knowledge).padStart(2)}` +
    ` | tech ${String(row.technologies).padStart(2)}` +
    ` | ill ${String(row.infected).padStart(2)} disasters ${String(row.disasters).padStart(2)}`
  );
}

/** A human-readable inspection of a single agent (for debugging). */
export function inspectAgent(agent: Agent, world: World, config: Config): string {
  const lines: string[] = [
    agent.describe(),
    `  Sex:       ${agent.sex}`,
    `  Stage:     ${agent.ageStage(config)}`,
    `  Age:       ${agent.age.toFixed(1)} years`,
    `  Health:    ${agent.health.toFixed(1)}`,
    `  Hunger:    ${agent.hunger.toFixed(1)}`,
    `  Energy:    ${agent.energy.toFixed(1)}`,
    `  Position:  (${agent.x}, ${agent.y})`,
    `  Status:    ${describeStatus(agent, world, config)}`,
    `  Sick:      ${agent.sick}`,
    `  Alive:     ${agent.alive}`,
    `  Generation: ${agent.generation}`,
    ...formatInventory(agent),
    ...formatParents(agent),
  ];
  if (agent.partner) lines.push(`  Partner:   #${agent.partner.id} (${agent.partner.sex})`);
  if (agent.children.length > 0) lines.push(`  Children:  ${agent.children.map((c) => `#${c.id}`).join(", ")}`);
  lines.push("  Traits:");
  for (const line of formatTraitsLines(agent)) lines.push(line);
  if (agent.relationships.length > 0) {
    lines.push("  Relationships:");
    const sorted = [...agent.relationships].sort((a, b) => b.strength - a.strength);
    for (const rel of sorted) lines.push(`    #${rel.agentId} -> ${rel.type} (${Math.round(rel.strength)})`);
  }
  if (agent.memories.length > 0) {
    lines.push(`  Recent memories (last ${Math.min(5, agent.memories.length)}):`);
    for (const m of agent.memories.slice(-5)) {
      lines.push(`    (day ${m.day}) ${m.description} [imp ${m.importance}]`);
    }
  }
  return lines.join("\n");
}

/** Inventory lines, e.g. "  Carrying:  food 12 · wood 7 · stone 0". */
function formatInventory(agent: Agent): string[] {
  const parts: string[] = [];
  for (const [type, qty] of agent.inventory) {
    if (qty > 0) parts.push(`${type} ${Math.round(qty)}`);
  }
  if (parts.length === 0) return ["  Carrying:  (empty)"];
  const suffix = agent.migrationTarget ? ` | travelling to (${agent.migrationTarget.x},${agent.migrationTarget.y})` : "";
  return [`  Carrying:  ${parts.join(" · ")}${suffix}`];
}
function formatParents(agent: Agent): string[] {
  if (agent.parents.length === 0) return ["  Parents:   (none)"];
  const parentLines = agent.parents.map((p) => {
    const label = p.sex === "female" ? "Mother" : "Father";
    return `#${p.id} (${label}, ${p.age.toFixed(1)}y, ${p.alive ? "alive" : "deceased"})`;
  });
  const grandparents = agent.parents.flatMap((p) => p.parents.map((g) => `#${g.id}`));
  const grandLine =
    grandparents.length > 0 ? ` [grandparents: ${[...new Set(grandparents)].join(", ")}]` : "";
  return [`  Parents:   ${parentLines.join(", ")}${grandLine}`];
}

/** Trait lines, e.g. "  Health        +8%". */
function formatTraitsLines(agent: Agent): string[] {
  const labels: [keyof typeof agent.traits, string][] = [
    ["health", "Health"],
    ["hungerResistance", "Hunger resist"],
    ["movement", "Movement"],
    ["energy", "Energy"],
    ["fertility", "Fertility"],
  ];
  return labels.map(([key, label]) => {
    const v = agent.traits[key];
    return `    ${label.padEnd(13)} ${v >= 0 ? "+" : ""}${(v * 100).toFixed(0)}%`;
  });
}

/**
 * A best-effort label of what the agent is currently doing, derived purely
 * from its state (never consumes randomness). Mirrors decideMove().
 */
function describeStatus(agent: Agent, world: World, config: Config): string {
  if (!agent.alive) return "Dead";
  if (agent.hunger >= config.hungerEatThreshold && world.foodAt(agent.x, agent.y) > 0)
    return "Eating";
  if (agent.hunger >= config.hungerSevere) return "Searching for food";
  if (agent.isChild(config) && agent.nearestLivingParent()) return "Staying near family";
  if (agent.energy <= config.energyLow) return "Resting";
  if (agent.migrationTarget) return "Travelling";
  if (agent.gatherTargetId !== null && (world.getResource(agent.gatherTargetId)?.quantity ?? 0) > 0)
    return "Gathering";
  return "Wandering";
}
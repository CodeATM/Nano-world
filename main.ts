/**
 * main.ts — Command-line entry point.
 *
 * Usage examples:
 *   npm start                       # 60 days with default config (seed 12345)
 *   node main.ts --days 1000        # 1000 days instantly
 *   node main.ts --seed 999 --initial-food 200 --population 100
 *   node main.ts --visualize-every 20   # print the map every 20 days
 *   node main.ts --inspect 42           # inspect one agent at the end
 *   node main.ts --events 20            # show the last 20 logged events
 *   node main.ts --quiet                # only the final summary
 *   node main.ts --wood 0 --stone 0     # no materials: no gathering, no trade
 *   node main.ts --trade-enabled 0      # trade off (economy experiment)
 *   node main.ts --migration-threshold 0.9  # everyone is unhappy: mass migration
 *
 * Simulation time is independent of real time: --days 365 runs a whole year
 * in well under a second.
 */

import { makeConfig } from "./config.ts";
import { Simulation } from "./simulation.ts";
import { formatDayRow, inspectAgent } from "./stats.ts";
import { render, legend } from "./view.ts";

// ---- Minimal argument parsing (no dependencies, easy to read) ------------

function has(argv: string[], name: string): boolean {
  return argv.includes(`--${name}`);
}

function numArg(argv: string[], name: string): number | undefined {
  const i = argv.indexOf(`--${name}`);
  if (i === -1 || i + 1 >= argv.length) return undefined;
  const value = Number(argv[i + 1]);
  return Number.isFinite(value) ? value : undefined;
}

function boolArg(argv: string[], name: string): number | undefined {
  const i = argv.indexOf(`--${name}`);
  if (i === -1 || i + 1 >= argv.length) return undefined;
  const value = argv[i + 1];
  if (value === "0" || value === "false") return 0;
  if (value === "1" || value === "true") return 1;
  return undefined;
}

// --------------------------------------------------------------------------

const args = process.argv.slice(2);
const days = numArg(args, "days") ?? 60;

const config = makeConfig({
  seed: numArg(args, "seed"),
  width: numArg(args, "width"),
  height: numArg(args, "height"),
  population: numArg(args, "population"),
  initialFood: numArg(args, "initial-food"),
  foodRegrowthPerDay: numArg(args, "food-regrowth"),
  woodAmount: numArg(args, "wood"),
  stoneAmount: numArg(args, "stone"),
  woodRegenPerDay: numArg(args, "wood-regen"),
  stoneRegenPerDay: numArg(args, "stone-regen"),
  gatheringEnabled: boolArg(args, "gathering-enabled"),
  gatherRatePerDay: numArg(args, "gather-rate"),
  tradeEnabled: boolArg(args, "trade-enabled"),
  tradeRange: numArg(args, "trade-range"),
  migrationEnabled: boolArg(args, "migration-enabled"),
  migrationThreshold: numArg(args, "migration-threshold"),
});

const visualizeEvery = numArg(args, "visualize-every") ?? 0;
const inspectId = numArg(args, "inspect");
const eventCount = numArg(args, "events") ?? 0;
const quiet = has(args, "quiet");

const sim = new Simulation(config);

console.log(
  `=== Artificial World | seed ${config.seed} | ${config.population} people | ${config.width}x${config.height} | ${days} days ===\n`,
);

for (let d = 0; d < days; d++) {
  sim.run(1); // one full day per iteration
  if (!quiet) console.log(formatDayRow(sim.dailyLog.at(-1)!));
  if (visualizeEvery > 0 && (d + 1) % visualizeEvery === 0) {
    console.log(`\n--- World map, day ${d + 1} ---`);
    console.log(render(sim.world, sim.agents));
    console.log(legend() + "\n");
  }
}

console.log("\n=== Final summary ===");
console.log(`Simulation time: day ${sim.day} (year ${sim.year})`);
console.log(`Population:      ${sim.agents.length}`);
console.log(`Living:          ${sim.agents.filter((a) => a.alive).length}`);
console.log(`Dead:            ${sim.agents.filter((a) => !a.alive).length}`);
console.log(`Total births:    ${sim.totalBirths}`);
console.log(`Total deaths:    ${sim.totalDeaths}`);
console.log(`Available food:  ${sim.world.totalFood()}`);
console.log(`Wood / stone:    ${sim.world.totalResource("wood")} / ${sim.world.totalResource("stone")}`);
console.log(`Trades:          ${sim.tradeCount}`);
console.log(`Migrations:      ${sim.migrationsTotal}`);
console.log(
  `Settlements:     ${sim.settlementFormations} formed, ${sim.settlementDissolutions} dissolved, ${sim.activeSettlements()} active`,
);

const last = sim.dailyLog.at(-1);
if (last) {
  console.log(`Average age:     ${last.avgAge.toFixed(1)}`);
  console.log(`Average health:  ${last.avgHealth.toFixed(1)}`);
  console.log(`Average hunger:  ${last.avgHunger.toFixed(1)}`);
  console.log(`Average energy:  ${last.avgEnergy.toFixed(1)}`);
  console.log(`Sick:            ${last.sick}`);
  console.log(`Children:        ${last.children}`);
  console.log(`Adults:          ${last.adults}`);
  console.log(`Elders:          ${last.elders}`);
  console.log(`Partners:        ${last.partners}`);
  console.log(`Generations:     ${last.generations}`);
  console.log(`Avg family size: ${last.avgFamilySize.toFixed(1)}`);
  console.log(`Avg children:    ${last.avgChildren.toFixed(1)}`);
  console.log(`Avg relationship:${last.avgRelationshipStrength.toFixed(1)}`);
}

if (inspectId !== undefined) {
  const agent = sim.agents[inspectId];
  if (agent) {
    console.log("\n=== Agent inspection ===");
    console.log(inspectAgent(agent, sim.world, config));
  } else {
    console.log(`\nNo agent with id ${inspectId}`);
  }
}

if (eventCount > 0) {
  console.log(`\n=== Last ${eventCount} events ===`);
  for (const line of sim.events.slice(-eventCount)) console.log(line);
}

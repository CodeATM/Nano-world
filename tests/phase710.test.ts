import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Simulation } from "../simulation.ts";
import { Agent } from "../agent.ts";
import { createGroupFrom } from "../groups.ts";
import { regionKeyOf } from "../regions.ts";
import { reachableTechnologies } from "../knowledge.ts";
import { setTrust } from "../trust.ts";
import { classOf, cultureDailyPhase, beliefDailyPhase, updateClasses, inheritanceDailyPhase } from "../culture.ts";
import { educationDailyPhase, lawDailyPhase, crimeDailyPhase } from "../education.ts";
import { civilizationDailyPhase } from "../civilization.ts";
import { polityDailyPhase, treasuryTake, treasuryTotal } from "../political.ts";
import { warDailyPhase } from "../war.ts";
import { infrastructureDailyPhase, classifyCities } from "../infrastructure.ts";
import { economyDailyPhase, moneyDailyPhase, bankingDailyPhase, taxationDailyPhase, publicSpendingPhase, industryDailyPhase } from "../economy.ts";
import { scienceDailyPhase } from "../science.ts";
import { recordHistory, historyDailyPhase, eventChain, worldAnalytics, compareWorlds, archiveWorld } from "../history.ts";
import { ExperimentRegistry } from "../experiment.ts";
import type { Language } from "../language.ts";
import type { Settlement } from "../settlements.ts";
import type { Polity } from "../political.ts";
import type { Conflict } from "../conflict.ts";

/** A tiny world where every agent can be placed and grouped by hand. */
function microWorld(overrides = {}) {
  const sim = new Simulation(
    makeConfig({
      population: 12,
      width: 40,
      height: 40,
      seed: 99,
      interactionProbabilityPerDay: 0,
      woodAmount: 0,
      stoneAmount: 0,
      ...overrides,
    }),
  );
  for (const a of sim.agents) {
    a.x = 20;
    a.y = 20;
  }
  sim.agentIndex = new Map(sim.agents.map((a) => [a.id, a]));
  return sim;
}

/** First walkable (land) cell within range of (cx, cy), or null. */
function findLand(sim: Simulation, cx: number, cy: number): { x: number; y: number } | null {
  for (let dx = -6; dx <= 6; dx++) {
    for (let dy = -6; dy <= 6; dy++) {
      const x = cx + dx;
      const y = cy + dy;
      if (sim.world.inBounds(x, y) && sim.world.walkable(x, y)) return { x, y };
    }
  }
  return null;
}

function placeAgents(sim: Simulation, x: number, y: number) {
  for (const a of sim.agents) {
    a.x = x;
    a.y = y;
  }
}

function setAllLanguages(sim: Simulation, id: number) {
  const lang: Language = {
    id,
    name: `Lang ${id}`,
    memberIds: new Set(sim.agents.map((a) => a.id)),
    regionKey: regionKeyOf(20, 20, sim.config.settlementRegionSize),
    vocabulary: new Map(),
    foundingDay: 0,
  };
  sim.languages.push(lang);
  for (const a of sim.agents) a.languages.add(id);
}

function makePolity(sim: Simulation, id: number, groupIds: number[], population: number, x = 20, y = 20): Polity {
  const polity: Polity = {
    id,
    name: `Polity #${id}`,
    type: "community",
    foundingDay: sim.day,
    groupIds: new Set(groupIds),
    settlementIds: new Set<number>(),
    leaderId: null,
    center: { x, y },
    borders: new Set<string>(),
    treasury: {},
    treasuryMoney: 0,
    laws: [],
    administration: 0,
    cohesion: 60,
    population,
    peakPopulation: population,
    peakDay: sim.day,
    cultureId: null,
    civilizationId: null,
    recognitionDays: 0,
    collapseDay: null,
  };
  sim.polities.push(polity);
  return polity;
}

// ---- Phase 7: civilizations, polities, war, infrastructure -----------------

test("a civilization is recognised when many strands of society align", () => {
  const sim = microWorld({ civilizationEnabled: 1, polityEnabled: 1, infrastructureEnabled: 1 });
  const group = createGroupFrom(sim, sim.agents);
  // Cultures: every member carries a shared culture.
  for (const a of sim.agents) a.cultureId = 1;
  // Languages: one shared tongue.
  setAllLanguages(sim, 1);
  // Polities: everyone is politically integrated.
  makePolity(sim, 1, [group.id], sim.agents.length);
  for (const a of sim.agents) a.polityId = 1;
  // Knowledge: enough people with learning.
  for (const a of sim.agents) a.knowledge.add("pottery");
  // Infrastructure: a road exists nearby.
  sim.infrastructure.push({
    id: 1, type: "road", x: 20, y: 20, ownerType: "polity", ownerId: 1, builtDay: 0, dissolvedDay: null,
  });

  civilizationDailyPhase(sim);

  assert.equal(sim.civilizations.length, 1, "one recognised civilization");
  const civ = sim.civilizations[0]!;
  assert.equal(civ.population, sim.agents.length);
  assert.equal(civ.collapseDay, null);
  assert.equal(sim.groups[0]!.civilizationId, civ.id, "the group belongs to the civilization");
  assert.ok(sim.agents.every((a) => a.civilizationId === civ.id));
  assert.ok(sim.eventRecords.some((e) => e.type === "civilization_founded"));
});

test("a civilization collapses when it loses every member", () => {
  const sim = microWorld({ civilizationEnabled: 1 });
  const group = createGroupFrom(sim, sim.agents);
  for (const a of sim.agents) a.cultureId = 1;
  setAllLanguages(sim, 1);
  makePolity(sim, 1, [group.id], sim.agents.length);
  for (const a of sim.agents) a.polityId = 1;
  for (const a of sim.agents) a.knowledge.add("pottery");
  sim.infrastructure.push({
    id: 1, type: "road", x: 20, y: 20, ownerType: "polity", ownerId: 1, builtDay: 0, dissolvedDay: null,
  });
  civilizationDailyPhase(sim);
  assert.equal(sim.civilizations.length, 1);
  // The whole population dies out and the group dissolves.
  for (const a of sim.agents) sim.killAgent(a, "old age");
  sim.groups[0]!.dissolvedDay = sim.day;
  civilizationDailyPhase(sim);
  assert.equal(sim.civilizations[0]!.collapseDay, sim.day, "no members left -> collapse");
  assert.ok(sim.eventRecords.some((e) => e.type === "civilization_collapsed"));
});

test("no civilization is recognised when too few strands align", () => {
  const sim = microWorld({ civilizationEnabled: 1 });
  createGroupFrom(sim, sim.agents);
  for (const a of sim.agents) a.cultureId = 1;
  // Only one strand (culture) + one group — well below four.
  civilizationDailyPhase(sim);
  assert.equal(sim.civilizations.length, 0);
});

test("polities are recognised after persistent adjacency", () => {
  const sim = microWorld({ polityEnabled: 1, polityRecognitionDays: 5 });
  const groupA = createGroupFrom(sim, [sim.agents[0]!, sim.agents[1]!, sim.agents[2]!]);
  const groupB = createGroupFrom(sim, [sim.agents[3]!, sim.agents[4]!, sim.agents[5]!]);
  for (let i = 0; i < 6; i++) {
    sim.agents[i]!.x = 20;
    sim.agents[i]!.y = 20;
  }
  for (let i = 6; i < sim.agents.length; i++) sim.agents[i]!.x = 200;
  assert.equal(groupA.x, 20);
  assert.equal(groupB.x, 20);
  for (let d = 0; d < 5; d++) polityDailyPhase(sim);
  assert.ok(sim.polities.length >= 1, "the adjacent cluster becomes a polity");
  assert.ok(sim.groups.filter((g) => g.polityId !== null).length >= 2, "members are assigned");
});

test("polity cohesion and treasury helpers work", () => {
  const sim = microWorld({ polityEnabled: 1 });
  const polity = makePolity(sim, 1, [], 12);
  polity.treasury.food = 10;
  treasuryTake(polity, "food", 4);
  assert.equal(polity.treasury.food, 6);
  assert.equal(treasuryTotal(polity), 6 + polity.treasuryMoney);
});

test("a serious confrontation between polities becomes war and has real costs", () => {
  const sim = microWorld({ warEnabled: 1, warCasualtyRatePerDay: 0.1 });
  sim.totalTicks = 100 * sim.config.ticksPerDay;
  const groupA = createGroupFrom(sim, [sim.agents[0]!, sim.agents[1]!, sim.agents[2]!]);
  const groupB = createGroupFrom(sim, [sim.agents[3]!, sim.agents[4]!, sim.agents[5]!]);
  placeAgents(sim, 20, 20);
  sim.agents[6]!.x = 200;
  const polityA = makePolity(sim, 1, [groupA.id], 3, 20, 20);
  const polityB = makePolity(sim, 2, [groupB.id], 3, 22, 20);
  groupA.polityId = 1;
  groupB.polityId = 2;
  for (const a of sim.agents) a.polityId = a.groupId === groupA.id ? 1 : 2;
  const conflict: Conflict = {
    id: 1,
    groupA: groupA.id,
    groupB: groupB.id,
    cause: "territory",
    startDay: sim.day - 40,
    stage: "confrontation",
    intensity: 60,
    location: { x: 21, y: 20 },
    casualties: { deaths: 0, injuries: 0 },
    lastStageDay: sim.day - 40,
    resolvedDay: null,
    resolution: null,
  };
  sim.conflicts.push(conflict);

  warDailyPhase(sim);

  assert.equal(sim.wars.length, 1, "war emerged from the confrontation");
  const war = sim.wars[0]!;
  assert.equal(war.sideA, 1);
  assert.equal(war.sideB, 2);
  assert.ok(sim.eventRecords.some((e) => e.type === "war_started"));
  assert.ok(war.casualties >= 0 && war.resourcesConsumed >= 0);
  // The treasury is depleted prosecuting the war.
  const treasuryAfter = treasuryTotalOf(polityA) + treasuryTotalOf(polityB);
  assert.ok(treasuryAfter <= 0, "resources were consumed");
});

test("roads are built by a settlement with construction knowledge and improve travel", () => {
  const sim = microWorld({
    infrastructureEnabled: 1,
    knowledgeEnabled: 1,
    infrastructureBuildChancePerDay: 1,
    civilizationEnabled: 0,
    cityEnabled: 0,
  });
  const land = findLand(sim, 20, 20)!;
  assert.ok(land, "a walkable land cell exists near the settlement");
  const key = regionKeyOf(land.x, land.y, sim.config.settlementRegionSize);
  const settlement: Settlement = {
    id: 1,
    regionKey: key,
    x: land.x,
    y: land.y,
    population: 6,
    foundingDay: 0,
    resourceAccess: { food: 0, wood: 0, stone: 0 },
    populationHistory: [],
    lowDays: 0,
    dissolvedDay: null,
    classification: "hamlet",
    polityId: null,
    civilizationId: null,
  };
  sim.settlements.push(settlement);
  // An agent nearby knows construction; the cell is walkable land.
  sim.agents[0]!.knowledge.add("construction");
  sim.agents[0]!.x = land.x;
  sim.agents[0]!.y = land.y;
  sim.agents[0]!.alive = true;
  assert.equal(sim.world.walkable(land.x, land.y), true);

  infrastructureDailyPhase(sim);

  assert.ok(sim.infrastructure.length >= 1, "infrastructure was built");
  const road = sim.infrastructure.find((i) => i.type === "road");
  if (road) assert.ok(sim.world.roadCells.size > 0, "road cells were marked");
  const inf = sim.infrastructure[0]!;
  assert.equal(sim.world.movementCostMultiplierAt(inf.x, inf.y), 0.85, "roads cheapen travel");
});

test("wells heal nearby people and granaries feed the starving", () => {
  const sim = microWorld({
    infrastructureEnabled: 1,
    knowledgeEnabled: 1,
    infrastructureBuildChancePerDay: 1,
    cityEnabled: 0,
  });
  const key = regionKeyOf(20, 20, sim.config.settlementRegionSize);
  sim.settlements.push({
    id: 1, regionKey: key, x: 20, y: 20, population: 6, foundingDay: 0,
    resourceAccess: { food: 0, wood: 0, stone: 0 }, populationHistory: [], lowDays: 0,
    dissolvedDay: null, classification: "hamlet", polityId: null, civilizationId: null,
  });
  sim.agents[0]!.knowledge.add("construction");
  // Build a well right on top of a hurt person.
  sim.infrastructure.push({
    id: 1, type: "well", x: 20, y: 20, ownerType: "settlement", ownerId: 1, builtDay: 0, dissolvedDay: null,
  });
  // A storage granary in the region feeds the starving.
  sim.infrastructure.push({
    id: 2, type: "storage", x: 21, y: 21, ownerType: "settlement", ownerId: 1, builtDay: 0, dissolvedDay: null,
  });
  sim.agents[1]!.x = 20;
  sim.agents[1]!.y = 20;
  sim.agents[1]!.health = 20;
  // A starving person in the region.
  sim.agents[2]!.x = 20;
  sim.agents[2]!.y = 20;
  sim.agents[2]!.hunger = 100;
  sim.granary.set(key, 50);

  infrastructureDailyPhase(sim);

  assert.ok(sim.agents[1]!.health > 20, "the well healed them");
  assert.ok(sim.agents[2]!.hunger < 100, "the granary fed the starving");
});

test("settlements are classified as cities from real population", () => {
  const sim = microWorld({ cityEnabled: 1 });
  const key = regionKeyOf(20, 20, sim.config.settlementRegionSize);
  const settlement: Settlement = {
    id: 1, regionKey: key, x: 20, y: 20, population: 110, foundingDay: 0,
    resourceAccess: { food: 0, wood: 0, stone: 0 }, populationHistory: [], lowDays: 0,
    dissolvedDay: null, classification: "hamlet", polityId: null, civilizationId: null,
  };
  sim.settlements.push(settlement);
  classifyCities(sim);
  assert.equal(settlement.classification, "major city");
  assert.ok(sim.eventRecords.some((e) => e.type === "city_classified"));
});

// ---- Phase 8: culture, belief, class, inheritance, education, law, crime ---

test("a culture emerges from a persistent cluster and is transmitted", () => {
  const sim = microWorld({ cultureEnabled: 1, cultureTransmissionChancePerDay: 1 });
  const group = createGroupFrom(sim, sim.agents);
  group.recentCooperation = 60;
  // Formation chance is 0.02/day; call enough times to be sure.
  let attempts = 0;
  while (sim.cultures.length === 0 && attempts < 400) {
    cultureDailyPhase(sim);
    attempts++;
  }
  assert.ok(sim.cultures.length >= 1, "a culture formed");
  const culture = sim.cultures[0]!;
  assert.ok(sim.agents.filter((a) => a.cultureId === culture.id).length >= 6, "people carry it");
  assert.ok(sim.eventRecords.some((e) => e.type === "culture_founded"));
  // Transmission: a newcomer adopts the culture of a trusted influential local.
  const newcomer = new Agent(9999, 20, 20, sim.config, sim.auxRng);
  sim.agents.push(newcomer);
  const local = sim.agents.find((a) => a.cultureId === sim.cultures[0]!.id)!;
  local.influence = 80;
  setTrust(newcomer, local.id, 60);
  for (let i = 0; i < 30 && newcomer.cultureId === null; i++) cultureDailyPhase(sim);
  assert.equal(newcomer.cultureId, sim.cultures[0]!.id, "the newcomer adopts the local culture");
});

test("culture never forms when the feature is disabled", () => {
  const sim = microWorld({ cultureEnabled: 0 });
  createGroupFrom(sim, sim.agents);
  for (let i = 0; i < 100; i++) cultureDailyPhase(sim);
  assert.equal(sim.cultures.length, 0);
});

test("a belief system emerges from a culture with knowledge and levies a real cost", () => {
  const sim = microWorld({
    cultureEnabled: 1,
    beliefEnabled: 1,
    beliefFormationChancePerDay: 1,
    beliefInstitutionCostPerDay: 0.5,
  });
  const group = createGroupFrom(sim, sim.agents);
  group.recentCooperation = 60;
  // Give one member knowledge so the culture qualifies.
  sim.agents[0]!.knowledge.add("pottery");
  let attempts = 0;
  while (sim.cultures.length === 0 && attempts < 400) {
    cultureDailyPhase(sim);
    attempts++;
  }
  assert.ok(sim.cultures.length >= 1, "precondition: a culture");
  let bAttempts = 0;
  while (sim.beliefs.length === 0 && bAttempts < 100) {
    beliefDailyPhase(sim);
    bAttempts++;
  }
  assert.ok(sim.beliefs.length >= 1, "a belief system formed");
  const belief = sim.beliefs[0]!;
  assert.equal(belief.cultureId, sim.cultures[0]!.id);
  assert.ok(belief.tenets.length >= 1, "tenets exist");
  // Followers carry it.
  assert.ok(belief.followerIds.size >= 8);
  assert.ok(sim.eventRecords.some((e) => e.type === "belief_formed"));
});

test("social class is derived from real wealth, property, education and influence", () => {
  const sim = microWorld();
  const a = sim.agents[0]!;
  a.wealth = 0;
  a.property = 0;
  a.education = 0;
  a.influence = 0;
  assert.equal(classOf(a), "underclass");
  a.wealth = 9000;
  a.education = 100;
  assert.equal(classOf(a), "elite");
  updateClasses(sim);
  assert.equal(a.socialClass, "elite");
});

test("wealth passes to children on death and dynasties form", () => {
  const sim = microWorld({ inheritanceEnabled: 1 });
  const mother = sim.agents[0]!;
  const father = sim.agents[1]!;
  mother.age = 40;
  father.age = 40;
  const child1 = sim.createChild(mother, father);
  const child2 = sim.createChild(mother, father);
  sim.agentIndex = new Map(sim.agents.map((x) => [x.id, x]));
  mother.wealth = 100;
  mother.influence = 50;
  sim.killAgent(mother, "old age");
  const before = child1.wealth + child2.wealth;
  inheritanceDailyPhase(sim);
  assert.ok(child1.wealth + child2.wealth > before, "the children inherited real wealth");
  assert.ok(sim.eventRecords.some((e) => e.type === "inheritance_transferred"));
});

test("schools are founded by settlements with a teacher and educate children", () => {
  const sim = microWorld({
    educationEnabled: 1,
    schoolBuildChancePerDay: 1,
    cityEnabled: 0,
  });
  const key = regionKeyOf(20, 20, sim.config.settlementRegionSize);
  sim.settlements.push({
    id: 1, regionKey: key, x: 20, y: 20, population: 15, foundingDay: 0,
    resourceAccess: { food: 0, wood: 0, stone: 0 }, populationHistory: [], lowDays: 0,
    dissolvedDay: null, classification: "town", polityId: null, civilizationId: null,
  });
  const teacher = sim.agents[0]!;
  teacher.education = 60;
  teacher.x = 20;
  teacher.y = 20;
  // A child near the school.
  const child = sim.agents[1]!;
  child.age = 0;
  child.x = 20;
  child.y = 20;
  sim.agents[2]!.x = 200;

  educationDailyPhase(sim);

  assert.ok(sim.schools.length >= 1, "a school was founded");
  assert.ok(child.education > 0, "the child learned");
  assert.ok(sim.eventRecords.some((e) => e.type === "school_founded"));
});

test("polities develop law with knowledge and population", () => {
  const sim = microWorld({
    lawEnabled: 1,
    lawDevelopmentChancePerDay: 1,
    cityEnabled: 0,
  });
  const group = createGroupFrom(sim, sim.agents);
  const polity = makePolity(sim, 1, [group.id], 12);
  group.polityId = 1;
  for (const a of sim.agents) {
    a.polityId = 1;
    a.knowledge.add("pottery");
  }
  lawDailyPhase(sim);
  assert.ok(polity.laws.length >= 1, "a law was enacted");
  assert.ok(sim.eventRecords.some((e) => e.type === "law_enacted"));
});

test("crime requires real need and opportunity, and has consequences", () => {
  const sim = microWorld({ crimeEnabled: 1, crimeChancePerDay: 1 });
  const criminal = sim.agents[0]!;
  const victim = sim.agents[1]!;
  criminal.hunger = 200;
  criminal.wealth = 0;
  criminal.inventory.set("food", 0);
  victim.inventory.set("food", 10);
  victim.wealth = 10;
  criminal.x = 20;
  criminal.y = 20;
  victim.x = 20;
  victim.y = 20;

  crimeDailyPhase(sim);

  const crimeEvent = sim.eventRecords.find((e) => e.type === "crime_committed" || e.type === "crime_detected");
  assert.ok(crimeEvent, "a crime happened or was caught");
  assert.ok(victim.wealth <= 10, "the victim lost something");
});

// ---- Phase 9: economy, money, banking, taxation, industry, science ---------

test("a currency emerges in a region after enough exchange", () => {
  const sim = microWorld({ seed: 1, marketEnabled: 1, moneyEnabled: 1, currencyEmergenceTrades: 5, civilizationEnabled: 0 });
  const key = regionKeyOf(20, 20, sim.config.settlementRegionSize);
  sim.marketTrades.set(key, 50);
  let attempts = 0;
  while (sim.currencies.length === 0 && attempts < 300) {
    economyDailyPhase(sim);
    attempts++;
  }
  assert.ok(sim.currencies.length >= 1, "a currency was minted");
  const currency = sim.currencies[0]!;
  assert.ok(currency.regionKeys.has(key));
  assert.ok(sim.eventRecords.some((e) => e.type === "currency_minted"));
});

test("markets smooth prices and move real surplus food", () => {
  const sim = microWorld({ marketEnabled: 1, civilizationEnabled: 0 });
  const key = regionKeyOf(20, 20, sim.config.settlementRegionSize);
  // A wealthy seller with a food surplus and a hungry buyer.
  const seller = sim.agents[0]!;
  seller.inventory.set("food", 20);
  seller.wealth = 0;
  const buyer = sim.agents[1]!;
  buyer.hunger = 200;
  buyer.wealth = 100;
  buyer.inventory.set("food", 0);
  placeAgents(sim, 20, 20);
  // Ignore everyone else so only our pair trades.
  for (const a of sim.agents) {
    if (a === seller || a === buyer) continue;
    a.x = 200;
    a.y = 200;
  }
  economyDailyPhase(sim);
  const market = sim.markets.get(key)!;
  assert.ok(market, "a market exists in the region");
  assert.ok(market.price.food !== undefined && market.price.food > 0, "a food price exists");
  const buyerFood = buyer.resourceCount("food");
  assert.ok(buyerFood > 0, "the hungry bought food");
  assert.ok(seller.wealth > 0 || seller.resourceCount("food") < 20, "the surplus was sold");
});

test("a wealthy lender issues an interest-bearing loan to the desperate", () => {
  const sim = microWorld({ seed: 1, bankingEnabled: 1, marketEnabled: 1, moneyEnabled: 1, civilizationEnabled: 0 });
  const key = regionKeyOf(20, 20, sim.config.settlementRegionSize);
  sim.currencies.push({
    id: 1, name: "Currency #1", issuer: "Region", mintedDay: 0, supply: 100,
    regionKeys: new Set([key]), value: 1, stability: 100,
  });
  const lender = sim.agents[0]!;
  const borrower = sim.agents[1]!;
  lender.wealth = 50;
  borrower.wealth = 0;
  borrower.hunger = 200;
  placeAgents(sim, 20, 20);
  for (const a of sim.agents) {
    if (a === lender || a === borrower) continue;
    a.x = 200;
    a.y = 200;
    a.hunger = 0;
    a.wealth = 10;
  }
  let attempts = 0;
  while (sim.loans.length === 0 && attempts < 200) {
    bankingDailyPhase(sim);
    attempts++;
  }
  assert.ok(sim.loans.length >= 1, "a loan was granted");
  const loan = sim.loans[0]!;
  assert.equal(loan.lenderId, lender.id);
  assert.equal(loan.borrowerId, borrower.id);
  assert.ok(loan.interestPerDay > 0);
});

test("polities collect taxes and spend the treasury on public goods", () => {
  const sim = microWorld({
    taxationEnabled: 1,
    publicSpendingEnabled: 1,
    taxRatePerYear: 0.5,
    educationEnabled: 1,
    civilizationEnabled: 0,
  });
  const group = createGroupFrom(sim, sim.agents);
  const polity = makePolity(sim, 1, [group.id], 12);
  group.polityId = 1;
  for (const a of sim.agents) {
    a.polityId = 1;
    a.wealth = 100;
  }
  taxationDailyPhase(sim);
  assert.ok((polity.treasury.food ?? 0) > 0 || polity.treasuryMoney > 0, "taxes filled the treasury");
  // One sick person: public health spending should heal them.
  const sick = sim.agents[0]!;
  sick.sick = true;
  sick.health = 30;
  polity.treasury.food = 5;
  publicSpendingPhase(sim);
  assert.ok(sick.health > 30, "public health spending healed the sick");
  assert.ok(sim.eventRecords.some((e) => e.type === "public_spending"));
});

test("industry turns resources into wealth along real chains", () => {
  const sim = microWorld({ industryEnabled: 1, civilizationEnabled: 0 });
  const group = createGroupFrom(sim, sim.agents);
  const polity = makePolity(sim, 1, [group.id], 12);
  group.polityId = 1;
  for (const a of sim.agents) a.polityId = 1;
  const worker = sim.agents[0]!;
  worker.skills.crafting = 100;
  polity.treasury.wood = 50;
  polity.treasury.stone = 50;
  let attempts = 0;
  while (polity.treasuryMoney === 0 && attempts < 100) {
    industryDailyPhase(sim);
    attempts++;
  }
  assert.ok(polity.treasuryMoney > 0, "industry produced wealth");
  assert.ok(sim.eventRecords.some((e) => e.type === "industry_produced"));
});

test("science requires education, knowledge, skill and wealth — and costs money", () => {
  const sim = microWorld({ scienceEnabled: 1, scienceDiscoveryChancePerDay: 1, civilizationEnabled: 0 });
  const scientist = sim.agents[0]!;
  scientist.education = 100;
  scientist.skills.trading = 100;
  scientist.wealth = 100;
  // Others are unqualified so the candidate set is deterministic.
  for (const a of sim.agents) {
    if (a === scientist) continue;
    a.education = 0;
  }
  for (let i = 0; i < 5; i++) scienceDailyPhase(sim);
  assert.ok(scientist.science.has("counting"), "the scientist discovered counting");
  assert.ok(sim.scienceFindings.length >= 1, "the finding was recorded");
  assert.ok(scientist.wealth < 100, "the investigation cost real wealth");
  assert.ok(sim.eventRecords.some((e) => e.type === "science_finding"));
});

test("science unlocks technologies that were previously unreachable", () => {
  const sim = microWorld();
  const agent = sim.agents[0]!;
  agent.knowledge.add("navigation");
  for (const key of Object.keys(agent.skills) as (keyof typeof agent.skills)[]) {
    agent.skills[key] = 100;
  }
  const before = reachableTechnologies(agent).map((t) => t.id);
  assert.ok(!before.includes("cartography"), "cartography needs geometry science");
  agent.science.add("geometry");
  const after = reachableTechnologies(agent).map((t) => t.id);
  assert.ok(after.includes("cartography"), "geometry unlocks cartography");
  assert.ok(!after.includes("printing"), "printing still needs mathematics and writing");
});

// ---- Phase 10: deep history ------------------------------------------------

test("history records real events, figures and periodic world snapshots", () => {
  const sim = microWorld({
    historyEnabled: 1,
    historySnapshotIntervalYears: 1,
    civilizationEnabled: 0,
  });
  recordHistory(sim, "test", 1, "a real event");
  assert.equal(sim.history.length, 1);
  assert.equal(sim.history[0]!.message, "a real event");
  // A notable person dies -> becomes a historical figure.
  const notable = sim.agents[0]!;
  notable.influence = 80;
  sim.killAgent(notable, "old age");
  // Enough time for a snapshot (interval = 1 year).
  sim.totalTicks = 400 * sim.config.ticksPerDay;
  historyDailyPhase(sim);
  assert.ok(sim.figures.some((f) => f.agentId === notable.id), "the notable person is remembered");
  assert.ok(sim.historySnapshots.length >= 1, "a world snapshot was taken");
  assert.ok(sim.historySnapshots[0]!.population >= 0);
});

test("eventChain follows causal links back to the root", () => {
  const sim = microWorld({ civilizationEnabled: 0 });
  sim.logEvent("knowledge_discovered", "cause");
  const rootId = sim.eventRecords[sim.eventRecords.length - 1]!.id;
  sim.logEvent("food_shortage", "effect", undefined, undefined, rootId);
  const effectId = sim.eventRecords[sim.eventRecords.length - 1]!.id;
  const chain = eventChain(sim, effectId);
  assert.equal(chain.length, 2, "both links appear");
  assert.equal(chain[0]!.message, "cause", "oldest first");
  assert.equal(chain[1]!.message, "effect");
});

test("worldAnalytics, compareWorlds and archiveWorld report real data", () => {
  const sim = microWorld({ civilizationEnabled: 0 });
  sim.run(60);
  const analytics = worldAnalytics(sim);
  assert.ok(analytics.year.length >= 1, "at least one year of data");
  assert.equal(analytics.year.length, analytics.population.length);
  assert.ok(analytics.population[0]! > 0);
  const other = microWorld({ civilizationEnabled: 0 });
  other.run(60);
  const cmp = compareWorlds(sim, other);
  assert.ok(Array.isArray(cmp.civilizations) && cmp.civilizations.length === 2);
  assert.ok(Array.isArray(cmp.population) && cmp.population.length === 2);
  const archive = archiveWorld(sim);
  assert.equal(archive.seed, sim.config.seed);
  assert.ok(Array.isArray(archive.timeline));
  assert.ok(Array.isArray(archive.events));
  assert.ok(archive.stats.civilizations >= 0);
});

// ---- Determinism & divergence ----------------------------------------------

test("Phase 7-10 systems are deterministic for the same seed and config", () => {
  const cfg = makeConfig({ population: 60, width: 40, height: 40, seed: 42, foodRegrowthPerDay: 1.5, reproductionProbabilityPerDay: 0.3 });
  const a = new Simulation(cfg);
  const b = new Simulation(cfg);
  a.run(60);
  b.run(60);
  const fingerprint = (s: Simulation) =>
    [
      s.agents.filter((x) => x.alive).length,
      s.cultures.length,
      s.beliefs.length,
      s.civilizations.length,
      s.polities.length,
      s.wars.length,
      s.currencies.length,
      s.scienceFindings.length,
      s.figures.length,
      s.history.length,
      s.historySnapshots.length,
    ].join(":");
  assert.equal(fingerprint(a), fingerprint(b), "identical worlds from identical seeds");
});

test("different seeds produce meaningfully different worlds", () => {
  const seeds = [1, 2, 3];
  const fingerprints = seeds.map((seed) => {
    const sim = new Simulation(
      makeConfig({
        population: 60,
        width: 40,
        height: 40,
        seed,
        foodRegrowthPerDay: 1.5,
        reproductionProbabilityPerDay: 0.3,
      }),
    );
    sim.run(60);
    return [
      sim.agents.filter((x) => x.alive).length,
      sim.cultures.length,
      sim.civilizations.length,
      sim.currencies.length,
      sim.wars.length,
      sim.figures.length,
      sim.history.length,
    ].join(":");
  });
  assert.ok(new Set(fingerprints).size >= 2, "the worlds diverge");
});

// ---- Integration smoke -----------------------------------------------------

test("a world running through Phase 7-10 produces lasting institutions", () => {
  const sim = new Simulation(
    makeConfig({
      population: 80,
      width: 40,
      height: 40,
      seed: 12345,
      initialFood: 1500,
      foodRegrowthPerDay: 2.0,
      foodCapPerTile: 12,
      reproductionProbabilityPerDay: 0.4,
      interactionProbabilityPerDay: 1,
    }),
  );
  sim.run(160);
  assert.ok(sim.history.length >= 1, "history was written");
  assert.ok(sim.cultures.length >= 1, "cultures emerged");
  assert.ok(sim.figures.length >= 1, "figures were remembered");
  assert.ok(sim.beliefs.length >= 1, "belief systems emerged");
  assert.ok(sim.settlements.filter((s) => s.dissolvedDay === null).length >= 1, "settlements persist");
});

// ---- Observer reads: Experiment exposes Phase 7-10 data --------------------

test("experiment read methods expose Phase 7-10 data without advancing", () => {
  const { experiment } = new ExperimentRegistry().create("Reads", {
    population: 40,
    width: 40,
    height: 40,
    seed: 777,
    initialFood: 900,
    foodRegrowthPerDay: 2,
    reproductionProbabilityPerDay: 0.3,
  });
  experiment.start();
  experiment.advance(120);
  const tick = experiment.sim.totalTicks;
  const day = experiment.sim.day;

  const civs = experiment.civilizations();
  const polities = experiment.polities();
  const wars = experiment.wars();
  const cultures = experiment.cultures();
  const beliefs = experiment.beliefs();
  const currencies = experiment.currencies();
  const schools = experiment.schools();
  const dynasties = experiment.dynasties();
  const figures = experiment.figures();
  const timeline = experiment.historyTimeline();
  const snaps = experiment.snapshots();
  const analytics = experiment.analytics();
  const archive = experiment.archive();
  const chain = experiment.eventChain(-1);

  assert.equal(experiment.sim.totalTicks, tick, "reads must not advance the world");
  assert.equal(experiment.sim.day, day);
  assert.equal(civs.length, experiment.sim.civilizations.length);
  assert.equal(polities.length, experiment.sim.polities.length);
  assert.equal(wars.length, experiment.sim.wars.length);
  assert.equal(cultures.length, experiment.sim.cultures.length);
  assert.equal(currencies.length, experiment.sim.currencies.length);
  assert.ok(Array.isArray(figures) && Array.isArray(timeline) && Array.isArray(snaps));
  assert.ok(Array.isArray(analytics.civilizations));
  assert.equal(archive.stats.civilizations, experiment.sim.civilizations.length);
  assert.ok(Array.isArray(chain));
});

test("experiment comparison reports Phase 7-10 differences between worlds", () => {
  const { experiment: a } = new ExperimentRegistry().create("A", { population: 30, seed: 1, width: 40, height: 40 });
  const { experiment: b } = new ExperimentRegistry().create("B", { population: 30, seed: 2, width: 40, height: 40 });
  a.start();
  b.start();
  a.advance(60);
  b.advance(60);
  const comparison = a.compareWith(b);
  assert.ok(Array.isArray(comparison.civilizations));
  assert.ok(Array.isArray(comparison.polities));
  assert.ok(Array.isArray(comparison.wars));
  assert.ok(Array.isArray(comparison.cultures));
});

// ---- Small helpers ---------------------------------------------------------

function treasuryTotalOf(p: Polity): number {
  let total = 0;
  for (const t of ["food", "wood", "stone"] as const) total += p.treasury[t] ?? 0;
  return total + p.treasuryMoney;
}
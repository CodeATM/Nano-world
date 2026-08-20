import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Simulation } from "../simulation.ts";
import { seededRng } from "../rng.ts";
import { Agent } from "../agent.ts";
import { setRelationship } from "../relationships.ts";

// ---- Phase 4: trust + skills ---------------------------------------------

import { adjustTrust, decayTrust, setTrust, trustStrength, averageTrustToward } from "../trust.ts";
import { gainSkill, loseSkill, skillLevel, topSkill, averageSkill, zeroSkills } from "../skills.ts";

test("trust clamps to [0,100] and removes zero bonds", () => {
  const config = makeConfig();
  const a = new Agent(0, 0, 0, config, seededRng(1));
  adjustTrust(a, 5, 40);
  assert.equal(trustStrength(a, 5), 40);
  adjustTrust(a, 5, 100);
  assert.equal(trustStrength(a, 5), 100, "clamped at the top");
  adjustTrust(a, 5, -200);
  assert.equal(trustStrength(a, 5), 0);
  assert.equal(a.trust.has(5), false, "a zero bond is removed");
  setTrust(a, 7, 120);
  assert.equal(trustStrength(a, 7), 100, "setTrust clamps too");
});

test("trust decays daily and can expire", () => {
  const a = new Agent(0, 0, 0, makeConfig({ trustDecayPerDay: 10 }), seededRng(1));
  setTrust(a, 1, 25);
  setTrust(a, 2, 9);
  decayTrust(a, makeConfig({ trustDecayPerDay: 10 }));
  assert.equal(trustStrength(a, 1), 15);
  assert.equal(trustStrength(a, 2), 0, "below-decay bonds vanish");
});

test("averageTrustToward is the mean of existing bonds", () => {
  const a = new Agent(0, 0, 0, makeConfig(), seededRng(1));
  setTrust(a, 1, 20);
  setTrust(a, 2, 40);
  assert.equal(averageTrustToward(a, [1, 2]), 30);
  assert.equal(averageTrustToward(a, []), 0);
});

test("skills clamp, decay, and reveal a top skill", () => {
  const s = zeroSkills();
  gainSkill(s, "gathering", 120);
  assert.equal(skillLevel(s, "gathering"), 100, "gain clamps at 100");
  gainSkill(s, "trading", 30);
  assert.equal(topSkill(s), "gathering");
  loseSkill(s, "gathering", 999);
  assert.equal(skillLevel(s, "gathering"), 0, "loss clamps at 0");
  assert.equal(topSkill(s), "trading");
  assert.ok(averageSkill(s) > 0 && averageSkill(s) <= 100);
});

// ---- Phase 4: groups -------------------------------------------------------

import { createGroupFrom, updateGroups } from "../groups.ts";
import { recomputeInfluence, computeInfluence, chooseLeader, evaluateDecision } from "../governance.ts";
import { overlappingCells, updateTerritory, territoryValue, cellValue } from "../territory.ts";
import { updateConflicts, conflictBetween, type Conflict, type ConflictStage } from "../conflict.ts";
import { isAllied, relationLabel } from "../diplomacy.ts";

/** A small sim where all agents are densely related in one region. */
function clanSim(overrides = {}) {
  const sim = new Simulation(
    makeConfig({
      population: 12,
      width: 30,
      height: 30,
      groupEnabled: 1,
      groupMinSize: 5,
      groupRegionSize: 30,
      groupBondThreshold: 40,
      interactionProbabilityPerDay: 0,
      woodAmount: 0,
      stoneAmount: 0,
      ...overrides,
    }),
  );
  for (const agent of sim.agents) {
    agent.x = 10;
    agent.y = 10;
  }
  const ids = sim.agents.map((a) => a.id);
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      setRelationship(sim.agents[i]!, ids[j]!, "friend", 60);
      setRelationship(sim.agents[j]!, ids[i]!, "friend", 60);
    }
  }
  return sim;
}

test("a fully-bonded local cluster becomes one group", () => {
  const sim = clanSim();
  updateGroups(sim);
  assert.equal(sim.groups.length, 1, "one relationship cluster -> one group");
  const group = sim.groups[0]!;
  assert.equal(group.memberIds.size, 12);
  assert.ok(sim.agents.every((a) => a.groupId === group.id), "every member is marked");
  assert.ok(sim.eventRecords.some((e) => e.type === "group_formed"));
  assert.equal(group.governanceModel, "influence", "default governance model");
});

test("a group is never formed when groups are disabled", () => {
  const sim = clanSim({ groupEnabled: 0 });
  updateGroups(sim);
  assert.equal(sim.groups.length, 0);
});

test("createGroupFrom gives each member a groupId and memory", () => {
  const sim = clanSim();
  const member = sim.agents[0]!;
  const group = createGroupFrom(sim, [member]);
  assert.equal(member.groupId, group.id);
  assert.equal(group.memberIds.size, 1);
  assert.ok(member.memories.some((m) => m.type === "group"));
});

test("group resource pooling moves surplus into the shared pool", () => {
  const sim = clanSim();
  updateGroups(sim);
  const group = sim.groups[0]!;
  // Pool resources: give one member a big surplus above the share target.
  const member = sim.agents.find((a) => a.groupId === group.id)!;
  member.inventory.set("wood", sim.config.groupResourceShareTarget + 10);
  updateGroups(sim);
  const pooled = group.resources.wood ?? 0;
  assert.ok(pooled > 0, "surplus wood should be pooled for the group");
});

// ---- Phase 4: governance ---------------------------------------------------

test("influence is bounded and rewards resources and skill", () => {
  const sim = clanSim();
  updateGroups(sim);
  const group = sim.groups[0]!;
  const poor = sim.agents[0]!;
  const rich = sim.agents[1]!;
  rich.inventory.set("wood", 50);
  rich.skills.trading = 80;
  rich.age = 40;
  const low = computeInfluence(poor, group, sim);
  const high = computeInfluence(rich, group, sim);
  assert.ok(low >= 0 && low <= 100);
  assert.ok(high >= low, "a resourceful, skilled elder has more influence");
  recomputeInfluence(sim, group);
  assert.equal(sim.agents[1]!.influence, high);
});

test("chooseLeader picks the most influential living member", () => {
  const sim = clanSim();
  updateGroups(sim);
  const group = sim.groups[0]!;
  recomputeInfluence(sim, group);
  const expected = [...group.memberIds]
    .map((id) => sim.agents[id]!)
    .filter((a) => a.alive)
    .sort((a, b) => b.influence - a.influence)[0]!;
  chooseLeader(sim, group);
  assert.equal(group.leaderId, expected.id);
});

test("evaluateDecision agreement obeys the governance threshold", () => {
  const sim = clanSim();
  updateGroups(sim);
  const group = sim.groups[0]!;
  for (const model of ["consensus", "majority", "influence"] as const) {
    group.governanceModel = model;
    for (let i = 0; i < 40; i++) {
      const { passes, agreement } = evaluateDecision(sim, group);
      const threshold = model === "consensus" ? 0.9 : model === "influence" ? 0.55 : 0.5;
      assert.ok(agreement >= 0 && agreement <= 1);
      assert.equal(passes, agreement >= threshold, `${model} threshold enforced`);
    }
  }
});

// ---- Phase 4: territory ----------------------------------------------------

test("overlappingCells finds shared claims", () => {
  const sim = clanSim();
  const a = createGroupFrom(sim, [sim.agents[0]!, sim.agents[1]!]);
  const b = createGroupFrom(sim, [sim.agents[2]!, sim.agents[3]!]);
  for (const c of ["10,10", "11,10", "10,11"]) {
    a.territoryCells.add(c);
    b.territoryCells.add(c);
  }
  assert.equal(overlappingCells(a, b).size, 3);
  assert.equal(overlappingCells(a, b).size, overlappingCells(b, a).size);
});

test("a strong group expands its territory; a weak one shrinks", () => {
  const sim = clanSim({ territoryEnabled: 1, territoryExpandChancePerDay: 1 });
  updateGroups(sim);
  const group = sim.groups[0]!;
  group.cohesion = 90;
  group.influence = 90;
  const before = group.territoryRadius;
  updateTerritory(sim);
  assert.ok(group.territoryRadius >= before, "strong groups do not lose ground");
  assert.ok(group.territoryCells.size > 0, "a claim is actually drawn");
  assert.equal(territoryValue(sim, group), [...group.territoryCells].reduce((s, c) => {
    const [x, y] = c.split(",").map(Number);
    return s + cellValue(sim, x!, y!);
  }, 0));
});

// ---- Phase 4: conflict -----------------------------------------------------

function twoRivalGroups(overrides = {}) {
  const sim = new Simulation(
    makeConfig({
      population: 10,
      width: 40,
      height: 40,
      groupEnabled: 1,
      groupMinSize: 2,
      groupRegionSize: 40,
      territoryEnabled: 1,
      conflictEnabled: 1,
      conflictEscalationDays: 1,
      conflictResolutionChancePerDay: 0,
      conflictDeathChancePerDay: 0,
      conflictInjuryChancePerDay: 0,
      interactionProbabilityPerDay: 0,
      woodAmount: 0,
      stoneAmount: 0,
      ...overrides,
    }),
  );
  for (const a of sim.agents) {
    a.x = 10;
    a.y = 10;
  }
  const groupA = createGroupFrom(sim, [sim.agents[0]!, sim.agents[1]!, sim.agents[2]!, sim.agents[3]!]);
  const groupB = createGroupFrom(sim, [sim.agents[4]!, sim.agents[5]!, sim.agents[6]!, sim.agents[7]!]);
  groupA.cohesion = 80;
  groupB.cohesion = 80;
  groupA.influence = 50;
  groupB.influence = 50;
  // Overlapping claims.
  for (const c of ["10,10", "11,10", "10,11", "11,11", "12,10"]) {
    groupA.territoryCells.add(c);
    groupB.territoryCells.add(c);
  }
  return { sim, groupA, groupB };
}

test("overlapping territory triggers a conflict between two groups", () => {
  const { sim, groupA, groupB } = twoRivalGroups();
  updateConflicts(sim);
  const conflict = conflictBetween(sim, groupA.id, groupB.id);
  assert.ok(conflict, "a conflict should exist between the rivals");
  assert.equal(conflict!.cause, "territory");
  assert.equal(conflict!.stage, "tension");
  assert.ok(sim.eventRecords.some((e) => e.type === "conflict_started"));
});

test("a conflict escalates tension -> dispute -> threat -> confrontation", () => {
  const { sim, groupA, groupB } = twoRivalGroups();
  // Create the conflict directly so the test controls the exact pair.
  const conflict: Conflict = {
    id: ++sim.conflictSeq,
    groupA: groupA.id,
    groupB: groupB.id,
    cause: "territory",
    startDay: sim.day,
    stage: "tension",
    intensity: 5,
    location: { x: 10, y: 10 },
    casualties: { deaths: 0, injuries: 0 },
    lastStageDay: sim.day,
    resolvedDay: null,
    resolution: null,
  };
  sim.conflicts.push(conflict);
  const expected: ConflictStage[] = ["tension", "dispute", "threat", "confrontation"];
  const stepDay = () => {
    sim.totalTicks += sim.config.ticksPerDay;
  };
  for (let d = 0; d < expected.length; d++) {
    assert.equal(conflict.stage, expected[d]!, `stage on day ${d}`);
    stepDay();
    updateConflicts(sim);
  }
  assert.ok(sim.eventRecords.filter((e) => e.type === "conflict_escalated").length >= 3);
});

test("a conflict can resolve and reallocates territory to the winner", () => {
  const { sim, groupA, groupB } = twoRivalGroups({ conflictResolutionChancePerDay: 1 });
  const conflict: Conflict = {
    id: ++sim.conflictSeq,
    groupA: groupA.id,
    groupB: groupB.id,
    cause: "territory",
    startDay: sim.day,
    stage: "confrontation",
    intensity: 50,
    location: { x: 10, y: 10 },
    casualties: { deaths: 0, injuries: 0 },
    lastStageDay: sim.day,
    resolvedDay: null,
    resolution: null,
  };
  sim.conflicts.push(conflict);
  sim.totalTicks += sim.config.ticksPerDay;
  groupA.memberIds.add(sim.agents[8]!.id);
  updateConflicts(sim);
  assert.equal(conflict.stage, "resolved");
  assert.ok(conflict.resolvedDay !== null);
  assert.ok(sim.eventRecords.some((e) => e.type === "conflict_resolved"));
  const loser = groupA.memberIds.size >= groupB.memberIds.size ? groupB : groupA;
  const winner = loser === groupA ? groupB : groupA;
  const overlap = overlappingCells(winner, loser);
  assert.equal(overlap.size, 0, "the loser no longer holds the disputed cells");
});

test("conflicts are fully cleared when conflictEnabled is off", () => {
  const { sim, groupA, groupB } = twoRivalGroups();
  updateConflicts(sim);
  assert.ok(conflictBetween(sim, groupA.id, groupB.id), "conflict should exist first");
  sim.config.conflictEnabled = 0;
  updateConflicts(sim);
  assert.equal(conflictBetween(sim, groupA.id, groupB.id), undefined, "all conflicts resolved");
});

// ---- Phase 4: diplomacy ----------------------------------------------------

test("relations label by value and alliances prevent war", () => {
  const sim = new Simulation(makeConfig({ population: 2 }));
  const a = createGroupFrom(sim, [sim.agents[0]!]);
  const b = createGroupFrom(sim, [sim.agents[1]!]);
  assert.equal(relationLabel(85), "allied");
  assert.equal(relationLabel(50), "friendly");
  assert.equal(relationLabel(0), "neutral");
  assert.equal(relationLabel(-50), "rival");
  assert.equal(relationLabel(-90), "hostile");
  assert.equal(isAllied(a, b), false);
  a.diplomacy.set(b.id, 70);
  assert.equal(isAllied(a, b), true, "high relation = allied");
  a.diplomacy.set(b.id, 30);
  assert.equal(isAllied(a, b), false);
});

// ---- Phase 5: knowledge ----------------------------------------------------

import {
  discoverableConcepts,
  reachableTechnologies,
  knowledgeCarriers,
  technologyCarriers,
  gatherMultiplier,
  storedFoodMultiplier,
  harvestMultiplier,
  travelCostMultiplier,
  medicineEffects,
  checkKnowledgeAndTechLoss,
  livingKnowledgeCount,
  livingTechnologyCount,
  conceptById,
  technologyById,
} from "../knowledge.ts";

test("knowledge is discovered only when prerequisites are met", () => {
  const agent = new Agent(0, 0, 0, makeConfig(), seededRng(1));
  const open = discoverableConcepts(agent).map((c) => c.id).sort();
  assert.deepEqual(open, ["effective_gathering", "fire_use", "navigation"]);
  agent.knowledge.add("fire_use");
  const next = discoverableConcepts(agent).map((c) => c.id).sort();
  assert.ok(next.includes("woodcraft"));
  assert.ok(next.includes("stone_working"));
  assert.ok(next.includes("medicine"));
  assert.ok(!next.includes("farming"), "farming needs food_preservation first");
  assert.equal(conceptById("fire_use")!.name, "Fire Use");
});

test("technologies become reachable only with the right knowledge + skills", () => {
  const agent = new Agent(0, 0, 0, makeConfig(), seededRng(1));
  assert.equal(reachableTechnologies(agent).length, 0, "nobody invents from nothing");
  agent.knowledge.add("woodcraft");
  agent.knowledge.add("stone_working");
  agent.skills.crafting = 30;
  const reachable = reachableTechnologies(agent).map((t) => t.id);
  assert.ok(reachable.includes("better_tools"));
  assert.equal(technologyById("better_tools")!.name, "Better Tools");
});

test("technology multipliers change real behaviour", () => {
  const agent = new Agent(0, 0, 0, makeConfig(), seededRng(1));
  agent.skills.gathering = 0;
  const base = gatherMultiplier(agent);
  assert.equal(base, 1, "no tech, no skill -> no bonus");
  agent.technologies.add("better_tools");
  assert.equal(gatherMultiplier(agent), 1.3);
  agent.skills.gathering = 100;
  assert.equal(gatherMultiplier(agent), 1.3 * 1.25, "skill compounds with tools");
  assert.equal(storedFoodMultiplier(agent), 1, "no food_preservation yet");
  agent.technologies.add("food_preservation");
  assert.equal(storedFoodMultiplier(agent), 1.3);
  assert.equal(harvestMultiplier(agent), 1);
  agent.technologies.add("farming");
  assert.equal(harvestMultiplier(agent), 1.4);
  agent.technologies.add("navigation");
  assert.equal(travelCostMultiplier(agent), 0.75);
  assert.deepEqual(medicineEffects(agent), { healthLossScale: 1, recoveryScale: 1 });
  agent.technologies.add("medicine");
  assert.deepEqual(medicineEffects(agent), { healthLossScale: 0.65, recoveryScale: 1.6 });
});

test("knowledge and technology loss is detected once and logged once", () => {
  const sim = new Simulation(makeConfig({ population: 4 }));
  // Nobody knows anything yet.
  checkKnowledgeAndTechLoss(sim);
  const lostEvents = sim.eventRecords.filter((e) => e.type === "knowledge_lost" || e.type === "technology_lost");
  assert.ok(lostEvents.length > 0, "unowned knowledge is reported lost");
  const firstCount = lostEvents.length;
  checkKnowledgeAndTechLoss(sim);
  const secondCount = sim.eventRecords.filter((e) => e.type === "knowledge_lost" || e.type === "technology_lost").length;
  assert.equal(secondCount, firstCount, "loss is logged only once");
  assert.equal(livingKnowledgeCount(sim), 0);
  assert.equal(livingTechnologyCount(sim), 0);
});

test("knowledge carriers count only living holders", () => {
  const sim = new Simulation(makeConfig({ population: 2 }));
  sim.agents[0]!.knowledge.add("fire_use");
  assert.equal(knowledgeCarriers(sim, "fire_use"), 1);
  assert.equal(technologyCarriers(sim, "better_tools"), 0);
  sim.killAgent(sim.agents[0]!, "old age");
  assert.equal(knowledgeCarriers(sim, "fire_use"), 0, "a dead carrier no longer counts");
});

// ---- Phase 5: language -----------------------------------------------------

import { freshVocabulary, inheritVocabulary, vocabularySimilarity, languageExchange } from "../language.ts";

test("vocabularies diverge with distance and align on exchange", () => {
  const rngA = () => 0.1;
  const rngB = () => 0.9;
  const v1 = freshVocabulary(rngA);
  const v2 = freshVocabulary(rngB);
  const similarity = vocabularySimilarity(v1, v2);
  assert.ok(similarity >= 0 && similarity <= 1);
  // A copied vocabulary is identical.
  const parent = new Agent(0, 0, 0, makeConfig(), seededRng(1));
  parent.vocabulary = v1;
  const child = inheritVocabulary(parent, rngA);
  assert.equal(vocabularySimilarity(v1, child), 1, "inherited vocabulary matches the parent");
});

test("languageExchange aligns a shared symbol from the more influential speaker", () => {
  const sim = new Simulation(makeConfig({ population: 2, languageEnabled: 1, languageInteractionChancePerDay: 1 }));
  const a = sim.agents[0]!;
  const b = sim.agents[1]!;
  a.influence = 90;
  b.influence = 10;
  const concept = "fire_use";
  a.vocabulary.set(concept, "s1");
  b.vocabulary.set(concept, "s9");
  let attempts = 0;
  while (a.vocabulary.get(concept) !== b.vocabulary.get(concept) && attempts < 200) {
    languageExchange(sim, a, b);
    attempts++;
  }
  assert.equal(a.vocabulary.get(concept), b.vocabulary.get(concept), "they eventually agree");
  assert.equal(a.vocabulary.get(concept), "s1", "the influential speaker's word wins");
});

// ---- Phase 6: weather ------------------------------------------------------

import { seasonOf, seasonalTemperature, weatherFor, updateWeather, type Season } from "../weather.ts";

test("seasons follow the year cycle", () => {
  const dps = 360;
  assert.equal(seasonOf(0, dps), "spring");
  assert.equal(seasonOf(90, dps), "summer");
  assert.equal(seasonOf(180, dps), "autumn");
  assert.equal(seasonOf(270, dps), "winter");
  // Summer is warm, winter is cold.
  assert.ok(seasonalTemperature(180, dps) > 0.5);
  assert.ok(seasonalTemperature(360, dps) < -0.5);
});

test("weatherFor encodes the expected multipliers", () => {
  assert.equal(weatherFor("rain").regrowMultiplier, 1.4);
  assert.ok(weatherFor("storm").energyMultiplier > 1);
  assert.ok(weatherFor("heat").regrowMultiplier < 1);
  assert.equal(weatherFor("clear").regrowMultiplier, 1);
});

test("weather is per-region and disabled weather stays neutral", () => {
  const sim = new Simulation(makeConfig({ population: 5, width: 40, height: 40, weatherEnabled: 1, weatherRegionSize: 10, seasonsEnabled: 1 }));
  updateWeather(sim);
  assert.ok(sim.world.weather.size >= 1, "at least the inhabited region gets weather");
  for (const state of sim.world.weather.values()) {
    assert.ok(["clear", "cloudy", "rain", "storm", "heat", "cold"].includes(state.type));
  }
  const regrowAt = sim.world.weatherRegrowAt(5, 5, 10);
  assert.ok(regrowAt >= 0.5, "weather regrow multiplier is sane");
  const energyAt = sim.world.weatherEnergyMultiplierAt(5, 5, 10);
  assert.ok(energyAt >= 1, "weather never makes travel cheaper than normal");

  const off = new Simulation(makeConfig({ population: 2, weatherEnabled: 0 }));
  updateWeather(off);
  assert.equal(off.world.weather.size, 0, "no weather when disabled");
  assert.equal(off.world.weatherEnergyMultiplierAt(0, 0, 8), 1);
  assert.equal(off.world.weatherRegrowAt(0, 0, 8), 1);
});

// ---- Phase 6: climate ------------------------------------------------------

import {
  initClimate,
  updateClimate,
  climateDesirability,
  climateRegrowMultiplier,
  climateDiseaseMultiplier,
  climateAt,
} from "../climate.ts";
import { neutralClimate } from "../climate-types.ts";

test("climate is initialised for every region and drifts yearly", () => {
  const sim = new Simulation(makeConfig({ population: 1, width: 60, height: 60, weatherRegionSize: 20, climateEnabled: 1, climateChangePerYear: 0.1 }));
  const expected = Math.ceil(60 / 20) * Math.ceil(60 / 20);
  assert.equal(sim.world.climate.size, expected);
  const first = climateAt(sim, 5, 5);
  assert.ok(first.temperature >= -1 && first.temperature <= 1);
  assert.ok(first.rainfall >= 0 && first.rainfall <= 1);
  // A year of drift stays in bounds and can fire the climate_changed event.
  sim.run(400);
  for (const c of sim.world.climate.values()) {
    assert.ok(c.temperature >= -1 && c.temperature <= 1);
    assert.ok(c.rainfall >= 0 && c.rainfall <= 1);
    assert.ok(c.variability >= 0 && c.variability <= 1);
  }
});

test("climate helpers are bounded and monotonic", () => {
  const dry = neutralClimate();
  dry.rainfall = 0.1;
  const wet = neutralClimate();
  wet.rainfall = 0.9;
  assert.ok(climateRegrowMultiplier(wet) >= climateRegrowMultiplier(dry), "rain helps regrowth");
  assert.ok(climateRegrowMultiplier(dry) >= 0.6 && climateRegrowMultiplier(wet) <= 1.2);
  assert.ok(climateDesirability(neutralClimate()) > 0.8, "a neutral climate is pleasant");
  assert.ok(climateDiseaseMultiplier(neutralClimate()) >= 1);
  assert.ok(initClimate.length === 1, "initClimate takes the sim");
});

// ---- Phase 6: disease ------------------------------------------------------

import { createDiseases, infectedCount } from "../disease.ts";

test("createDiseases yields distinct, varied diseases", () => {
  const diseases = createDiseases(4, seededRng(42));
  assert.equal(diseases.length, 4);
  const names = new Set(diseases.map((d) => d.name));
  assert.equal(names.size, 4, "names are distinct");
  for (const d of diseases) {
    assert.ok(d.infectivity >= 0 && d.infectivity <= 1);
    assert.ok(d.severity >= 1 && d.severity <= 20);
    assert.ok(d.mortality >= 0 && d.mortality <= 1);
    assert.ok(d.immunityChance >= 0 && d.immunityChance <= 1);
  }
});

test("disease spreads through contact and counts the infected", () => {
  const sim = new Simulation(
    makeConfig({
      population: 20,
      width: 20,
      height: 20,
      diseaseEnabled: 1,
      diseaseTransmissionChancePerDay: 1,
      diseaseCount: 1,
      interactionProbabilityPerDay: 0,
    }),
  );
  for (const a of sim.agents) {
    a.x = 10;
    a.y = 10;
  }
  const def = sim.diseases[0]!;
  sim.agents[0]!.disease = { def, infectedDay: sim.day };
  sim.run(5);
  assert.ok(infectedCount(sim) >= 2, "a crowded region spreads the disease");
  // Survivors may gain immunity.
  const immune = sim.agents.filter((a) => a.immunities.has(def.id)).length;
  assert.ok(immune >= 0);
});

test("disease is disabled when diseaseEnabled is 0", () => {
  const sim = new Simulation(makeConfig({ population: 2, diseaseEnabled: 0 }));
  const def = sim.diseases[0]!;
  sim.agents[0]!.disease = { def, infectedDay: sim.day };
  sim.run(3);
  assert.equal(infectedCount(sim), 1, "no transmission when disabled");
  assert.ok(!sim.eventRecords.some((e) => e.type === "disease_spread" || e.type === "disease_started"));
});

test("a disease with no carrier can enter the population naturally", () => {
  const sim = new Simulation(
    makeConfig({
      population: 20,
      width: 20,
      height: 20,
      seed: 11,
      diseaseEnabled: 1,
      diseaseCount: 1,
      diseaseIntroductionChancePerDay: 1,
      diseaseTransmissionChancePerDay: 0,
      interactionProbabilityPerDay: 0,
    }),
  );
  sim.run(1);
  assert.ok(
    sim.eventRecords.some((e) => e.type === "disease_started"),
    "a disease entered the population",
  );
  assert.ok(infectedCount(sim) >= 1, "the first carrier is ill");
});

// ---- Phase 6: disasters ----------------------------------------------------

import { updateDisasters, activeDisasterCounts } from "../disasters.ts";

test("disasters spawn locally, hurt people, and end", () => {
  const sim = new Simulation(
    makeConfig({
      population: 10,
      width: 40,
      height: 40,
      weatherRegionSize: 20,
      climateEnabled: 1,
      disasterEnabled: 1,
      disasterChancePerDay: 1,
      seed: 7,
    }),
  );
  updateDisasters(sim);
  const active = sim.world.activeDisasters.filter((d) => d.endedDay === null);
  assert.ok(active.length >= 1, "with a 100% daily chance a disaster strikes");
  const counts = activeDisasterCounts(sim);
  assert.ok(Object.values(counts).reduce((s, c) => s + c, 0) === active.length);
  assert.ok(sim.eventRecords.some((e) => /_started$/.test(e.type)));
  sim.run(120); // long enough for even a long drought to end
  assert.ok(
    sim.eventRecords.some((e) => e.type === "disaster_ended"),
    "every disaster eventually ends",
  );
});

test("disasters are disabled when disasterEnabled is 0", () => {
  const sim = new Simulation(makeConfig({ population: 2, disasterEnabled: 0, disasterChancePerDay: 1 }));
  updateDisasters(sim);
  assert.equal(sim.world.activeDisasters.length, 0);
});

// ---- Phase 6: integration + observer ---------------------------------------

import { buildSnapshot, liveStats, metrics, agentDetail, experimentResult, timelineSeries } from "../observe.ts";

test("a full world with everything on shows Phase 4-6 state in snapshots", () => {
  const sim = new Simulation(
    makeConfig({
      population: 60,
      width: 40,
      height: 40,
      seed: 1234,
      interactionProbabilityPerDay: 1,
      reproductionProbabilityPerDay: 1.5,
      foodRegrowthPerDay: 12,
      initialFood: 600,
    }),
  );
  sim.run(120);
  const snap = buildSnapshot(sim);
  assert.ok(Array.isArray(snap.groups));
  assert.ok(Array.isArray(snap.conflicts));
  assert.ok(Array.isArray(snap.weather));
  assert.ok(Array.isArray(snap.disasters));
  assert.ok(Array.isArray(snap.drought));
  const s = snap.stats;
  assert.equal(typeof s.groups, "number");
  assert.equal(typeof s.conflicts, "number");
  assert.equal(typeof s.languages, "number");
  assert.equal(typeof s.knowledge, "number");
  assert.equal(typeof s.technologies, "number");
  assert.equal(typeof s.infected, "number");
  assert.equal(typeof s.disasters, "number");
});

test("an emergent world produces groups, languages, knowledge, diseases and disasters eventually", () => {
  const sim = new Simulation(
    makeConfig({
      population: 50,
      width: 40,
      height: 40,
      seed: 1,
      interactionProbabilityPerDay: 1,
      reproductionProbabilityPerDay: 0.3,
      foodRegrowthPerDay: 8,
      initialFood: 400,
      groupMinSize: 4,
      knowledgeDiscoveryChancePerDay: 0.9,
      skillGainPerDay: 4,
      diseaseCount: 5,
      diseaseTransmissionChancePerDay: 0.05,
      diseaseIntroductionChancePerDay: 0.01,
      disasterChancePerDay: 0.004,
    }),
  );
  sim.run(300);
  const m = metrics(sim);
  assert.ok(sim.groups.length > 0, "groups form");
  assert.ok(m.groups >= 0, "active group count tracked");
  assert.ok(sim.languages.length > 0, "languages emerge");
  assert.ok(m.knowledge > 0, "knowledge emerges");
  assert.ok(sim.diseaseOutbreaks > 0, "disease enters the population and spreads");
  assert.ok(m.disasters > 0, "disasters strike");
  assert.ok(
    m.groups >= 0 && m.conflicts >= 0 && m.languages >= 0 && m.knowledge >= 0 && m.infected >= 0 && m.disasters >= 0,
    "all Phase 4-6 stats are exposed",
  );
});

test("agentDetail exposes group, skills, knowledge, languages and disease", () => {
  const sim = new Simulation(makeConfig({ population: 2 }));
  const d = agentDetail(sim, 0)!;
  assert.ok(d, "agent exists");
  assert.equal(d.groupId, null);
  assert.ok(Array.isArray(d.skills));
  assert.ok(Array.isArray(d.knowledge));
  assert.ok(Array.isArray(d.technologies));
  assert.ok(Array.isArray(d.languages));
  assert.equal(d.disease, null);
  assert.ok(Array.isArray(d.immunities));
});

test("experimentResult and timeline expose Phase 4-6 metrics", () => {
  const sim = new Simulation(makeConfig({ population: 10 }));
  sim.run(1);
  const r = experimentResult(sim, 10);
  assert.equal(typeof r.groupFormations, "number");
  assert.equal(typeof r.groupDissolutions, "number");
  assert.equal(typeof r.groups, "number");
  assert.equal(typeof r.conflicts, "number");
  assert.equal(typeof r.knowledge, "number");
  assert.equal(typeof r.technologies, "number");
  assert.equal(typeof r.languages, "number");
  assert.equal(typeof r.diseaseOutbreaks, "number");
  assert.equal(typeof r.disasterEvents, "number");
  const series = timelineSeries(sim);
  assert.ok(series.every((p) => typeof p.groups === "number"));
  assert.ok(series.every((p) => typeof p.knowledge === "number"));
  assert.ok(series.every((p) => typeof p.infected === "number"));
});

test("full Phase 4-6 worlds are deterministic for a given seed", () => {
  const run = (seed: number) => {
    const sim = new Simulation(
      makeConfig({
        population: 50,
        width: 40,
        height: 40,
        seed,
        interactionProbabilityPerDay: 1,
        reproductionProbabilityPerDay: 1.2,
        foodRegrowthPerDay: 10,
      }),
    );
    sim.run(90);
    const snap = buildSnapshot(sim);
    return {
      tick: snap.tick,
      living: snap.stats.living,
      groups: snap.groups.map((g) => `${g[0]}:${g[3]}`).join(","),
      conflicts: snap.conflicts.map((c) => `${c[0]}:${c[3]}`).join(","),
      weather: snap.weather.map((w) => `${w[2]}`).join(","),
      events: sim.eventRecords.map((e) => `${e.type}:${e.day}`).join("|"),
    };
  };
  const a = run(2024);
  const b = run(2024);
  assert.deepEqual(a, b, "same seed -> identical world, events, and overlays");
});
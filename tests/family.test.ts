import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Simulation } from "../simulation.ts";
import { Agent } from "../agent.ts";
import { getRelationship } from "../relationships.ts";
import { seededRng } from "../rng.ts";

/** A 2-person simulation whose agents we force to opposite sexes. */
function twoParents() {
  const sim = new Simulation(makeConfig({ population: 2 }));
  const mother = sim.agents[0]!;
  const father = sim.agents[1]!;
  mother.sex = "female";
  father.sex = "male";
  return { sim, mother, father };
}

test("birth creates a child with unique id, age 0, parents and relationships", () => {
  const { sim, mother, father } = twoParents();
  const child = sim.createChild(mother, father);

  assert.equal(child.age, 0);
  assert.ok(child.id > father.id, "child should get a fresh unique id");
  assert.ok(sim.agents.includes(child), "child should be added to the population");
  assert.equal(child.generation, 2, "child is one generation below its parents");

  assert.ok(child.parents.includes(mother));
  assert.ok(child.parents.includes(father));
  assert.ok(mother.children.includes(child));
  assert.ok(father.children.includes(child));

  assert.equal(getRelationship(child, mother.id)?.type, "child");
  assert.equal(getRelationship(child, father.id)?.type, "child");
  assert.equal(getRelationship(mother, child.id)?.type, "parent");
  assert.equal(getRelationship(father, child.id)?.type, "parent");
});

test("siblings are correctly identified", () => {
  const { sim, mother, father } = twoParents();
  const sib1 = sim.createChild(mother, father);
  const sib2 = sim.createChild(mother, father);

  assert.equal(getRelationship(sib1, sib2.id)?.type, "sibling");
  assert.equal(getRelationship(sib2, sib1.id)?.type, "sibling");
  assert.ok(sib1.parents.some((p) => p.children.includes(sib2)), "siblings share a parent");
});

test("family relationships persist after death and the family is notified", () => {
  const { sim, mother, father } = twoParents();
  const child = sim.createChild(mother, father);

  mother.alive = false;
  sim.notifyDeath(mother);

  assert.ok(child.parents.includes(mother), "child still references the dead parent");
  assert.equal(getRelationship(child, mother.id)?.type, "child", "relationship survives death");
  assert.ok(
    child.memories.some((m) => m.type === "death" && m.relatedAgentId === mother.id),
    "child should remember the parent's death",
  );
});

test("children become adults and elders at the configured ages", () => {
  const { sim, mother, father } = twoParents();
  const child = sim.createChild(mother, father);

  assert.ok(child.isChild(sim.config));
  child.age = sim.config.adultAge;
  assert.ok(child.isAdult(sim.config));
  assert.ok(child.isChild(sim.config) === false);
  child.age = sim.config.elderAge;
  assert.ok(child.isElder(sim.config));
  assert.equal(child.ageStage(sim.config), "elder");
});

test("multiple generations exist and ancestry stays traceable", () => {
  const { sim, mother, father } = twoParents();
  const child = sim.createChild(mother, father);

  // The child grows up and finds an unrelated partner.
  child.age = 20;
  const partner = new Agent(sim.nextAgentId++, child.x, child.y, sim.config, seededRng(1));
  partner.sex = "male";
  partner.age = 20;
  sim.agents.push(partner);

  const grandchild = sim.createChild(child, partner);
  assert.equal(grandchild.generation, child.generation + 1);

  const grandchildParent = grandchild.parents[0]!;
  assert.ok(
    grandchildParent.parents.includes(mother) || grandchildParent.parents.includes(father),
    "the grandparent link is reachable through the child",
  );
});

test("identical seeds produce identical families", () => {
  const cfg = makeConfig({ seed: 7, population: 40, reproductionProbabilityPerDay: 0.5 });
  const a = new Simulation(cfg);
  const b = new Simulation(makeConfig({ ...cfg }));
  a.run(200);
  b.run(200);

  assert.equal(a.agents.length, b.agents.length);
  assert.deepEqual(a.dailyLog, b.dailyLog);
  assert.equal(a.totalBirths, b.totalBirths);
  for (let i = 0; i < a.agents.length; i++) {
    assert.equal(a.agents[i]!.generation, b.agents[i]!.generation);
    assert.deepEqual(a.agents[i]!.traits, b.agents[i]!.traits);
  }
});
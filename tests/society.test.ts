import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Simulation } from "../simulation.ts";
import { Agent } from "../agent.ts";
import * as society from "../society.ts";
import {
  getRelationship,
  setRelationship,
  adjustRelationship,
  decayRelationships,
} from "../relationships.ts";
import { seededRng } from "../rng.ts";

/** Two adult agents of opposite sex on the same cell, no daily interactions. */
function pairSim(overrides = {}) {
  const sim = new Simulation(
    makeConfig({ population: 2, interactionProbabilityPerDay: 0, ...overrides }),
  );
  const a = sim.agents[0]!;
  const b = sim.agents[1]!;
  a.sex = "female";
  b.sex = "male";
  a.age = 20;
  b.age = 20;
  a.health = 90;
  b.health = 90;
  a.x = b.x = 5;
  a.y = b.y = 5;
  return { sim, a, b };
}

test("relationships can be created and their strength changed", () => {
  const { a, b } = pairSim();
  setRelationship(a, b.id, "friend", 10);
  assert.equal(getRelationship(a, b.id)?.strength, 10);

  adjustRelationship(a, b.id, 20);
  assert.equal(getRelationship(a, b.id)?.strength, 30);

  adjustRelationship(a, b.id, -1000);
  assert.equal(getRelationship(a, b.id)?.strength, 0, "strength is clamped to 0..100");
});

test("relationships decay; family decays more slowly than friends", () => {
  const { sim, a, b } = pairSim();

  setRelationship(a, b.id, "friend", 80);
  decayRelationships(a, sim.config);
  assert.equal(getRelationship(a, b.id)?.strength, 80 - sim.config.relationshipDecayRate);

  setRelationship(a, b.id, "sibling", 80);
  decayRelationships(a, sim.config);
  assert.equal(getRelationship(a, b.id)?.strength, 80 - sim.config.familyDecayRate);
  assert.ok(
    sim.config.familyDecayRate < sim.config.relationshipDecayRate,
    "family bonds should be stickier than casual ones",
  );
});

test("an interaction grows strength on both sides and creates memories", () => {
  const { sim, a, b } = pairSim();
  society.interact(sim, a, b);

  assert.ok(getRelationship(a, b.id)!.strength > 0);
  assert.ok(getRelationship(b, a.id)!.strength > 0);
  assert.ok(a.memories.some((m) => m.type === "interaction" && m.relatedAgentId === b.id));
  assert.ok(b.memories.some((m) => m.type === "interaction" && m.relatedAgentId === a.id));
});

test("partner formation requires enough relationship strength", () => {
  const { sim, a, b } = pairSim();
  const index = society.buildIndex(sim);

  setRelationship(a, b.id, "friend", 40); // below the threshold
  setRelationship(b, a.id, "friend", 40);
  society.partnerships(sim, index);
  assert.equal(a.partner, null, "below threshold should not partner");

  setRelationship(a, b.id, "friend", 80);
  setRelationship(b, a.id, "friend", 80);
  society.partnerships(sim, index);
  assert.equal(a.partner, b);
  assert.equal(b.partner, a);
  assert.equal(getRelationship(a, b.id)?.type, "partner");
});

test("a healthy compatible partner pair can have a child", () => {
  const { sim, a, b } = pairSim({ reproductionProbabilityPerDay: 100 });
  a.partner = b;
  b.partner = a;
  society.reproduction(sim);

  assert.equal(sim.agents.length, 3, "one child should be born");
  const child = sim.agents[2]!;
  assert.ok(child.parents.includes(a));
  assert.ok(child.parents.includes(b));
});

test("reproduction is blocked by low health", () => {
  const { sim, a, b } = pairSim({ reproductionProbabilityPerDay: 100 });
  a.partner = b;
  b.partner = a;
  a.health = 30;
  b.health = 30;
  society.reproduction(sim);
  assert.equal(sim.agents.length, 2, "sick parents should not reproduce");
});

test("reproduction is blocked between family members", () => {
  const { sim, a, b } = pairSim({ reproductionProbabilityPerDay: 100 });
  a.partner = b;
  b.partner = a;

  // Make a and b siblings (share a parent).
  const sharedParent = new Agent(sim.nextAgentId++, 0, 0, sim.config, seededRng(1));
  sim.agents.push(sharedParent);
  a.parents.push(sharedParent);
  b.parents.push(sharedParent);
  sharedParent.children.push(a, b);

  society.reproduction(sim);
  assert.equal(sim.agents.length, 3, "family members must not reproduce together");
});
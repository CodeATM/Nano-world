import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { World } from "../world.ts";
import { Agent } from "../agent.ts";
import { seededRng } from "../rng.ts";

const emptyCfg = makeConfig({ width: 20, height: 20 });

test("a hungry agent walks to visible food and eats it", () => {
  const cfg = makeConfig({ width: 20, height: 20, viewRadius: 30 });
  const world = World.empty(cfg);
  world.food[10][10] = 5;
  const agent = new Agent(0, 0, 0, cfg, seededRng(1));
  agent.hunger = 95;
  agent.energy = 100;

  let steps = 0;
  while (steps < 500 && !(agent.x === 10 && agent.y === 10)) {
    agent.act(world, cfg, seededRng(1000 + steps));
    steps++;
  }
  assert.equal(agent.x, 10, "agent should arrive at the food");
  assert.equal(agent.y, 10);
  assert.ok(world.food[10][10] < 5, "arriving at food should have eaten some");
  assert.ok(agent.hunger < 95, "eating should reduce hunger");
});

test("an agent with food underfoot stays to eat instead of walking away", () => {
  const world = World.empty(emptyCfg);
  const agent = new Agent(0, 5, 5, emptyCfg, seededRng(1));
  agent.hunger = 95;
  agent.energy = 100;
  world.food[5][5] = 3;
  const move = agent.decideMove(world, emptyCfg, seededRng(2));
  assert.equal(move, null);
  assert.equal(agent.resting, false);
});

test("a low-energy agent decides to rest in place", () => {
  const world = World.empty(emptyCfg);
  const agent = new Agent(0, 5, 5, emptyCfg, seededRng(1));
  agent.hunger = 0;
  agent.energy = 5;
  const move = agent.decideMove(world, emptyCfg, seededRng(2));
  assert.equal(move, null);
  assert.equal(agent.resting, true);
});

test("a satisfied agent wanders", () => {
  const world = World.empty(emptyCfg);
  const agent = new Agent(0, 5, 5, emptyCfg, seededRng(1));
  agent.hunger = 0;
  agent.energy = 100;
  const move = agent.decideMove(world, emptyCfg, seededRng(2));
  assert.ok(move !== null, "should choose to move somewhere");
});

test("movement never enters water or leaves the world", () => {
  const world = World.empty(emptyCfg);
  for (let x = 0; x < world.width; x++) world.water[0][x] = true; // a water wall
  const agent = new Agent(0, 10, 10, emptyCfg, seededRng(5));
  agent.hunger = 0;
  agent.energy = 100;
  for (let i = 0; i < 300; i++) {
    const move = agent.decideMove(world, emptyCfg, seededRng(i + 999));
    if (move) {
      agent.x += move.dx;
      agent.y += move.dy;
    }
    assert.ok(world.walkable(agent.x, agent.y), "agent must stay on land, in bounds");
  }
});

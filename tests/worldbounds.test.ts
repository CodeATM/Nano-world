import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Simulation } from "../simulation.ts";
import { World } from "../world.ts";
import { Agent } from "../agent.ts";
import { seededRng } from "../rng.ts";

/**
 * World-boundary invariants (V1 Final spec §2-5, §57-58, §70-73):
 *   - Agents must NEVER leave the simulation area, no matter how long the
 *     simulation runs or where they start.
 *   - Movement is constrained BEFORE a new position is committed.
 *   - Positions must always be finite (no NaN / Infinity).
 */

test("no agent ever leaves the world after 1, 2, 10 or 100 days", () => {
  for (const days of [1, 2, 10, 100]) {
    const sim = new Simulation(makeConfig());
    sim.run(days);
    const violations = sim.validateWorldBounds();
    assert.deepEqual(
      violations,
      [],
      `day ${days}: ${violations.length} living agent(s) escaped the world`,
    );
    assert.equal(sim.day, days, "simulation time must advance continuously");
  }
});

test("agents started against every boundary never escape (near-corner stress)", () => {
  const sim = new Simulation(makeConfig({ population: 60 }));
  const { width: w, height: h } = sim.world;
  const spots: [number, number][] = [
    [1, 1],
    [w - 2, 1],
    [1, h - 2],
    [w - 2, h - 2],
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
    [2, 0],
    [0, 2],
    [w - 3, 0],
    [0, h - 3],
  ];
  for (let i = 0; i < sim.agents.length; i++) {
    const [x, y] = spots[i % spots.length];
    if (sim.world.walkable(x, y)) {
      sim.agents[i]!.x = x;
      sim.agents[i]!.y = y;
    }
  }
  for (let d = 0; d < 10; d++) sim.run(1); // one full day at a time
  const violations = sim.validateWorldBounds();
  assert.deepEqual(
    violations,
    [],
    `${violations.length} agent(s) left the world after starting at a boundary`,
  );
});

test("long run with migration enabled keeps everyone inside for 100 days", () => {
  // Migration is the longest-distance travel path in the engine; a 100-day
  // run exercises target selection, arrival and the per-tick walk to it.
  const sim = new Simulation(makeConfig({ migrationEnabled: 1, population: 100 }));
  sim.run(100);
  assert.equal(sim.day, 100);
  assert.equal(sim.validateWorldBounds().length, 0, "migrants must stay in bounds");
  assert.ok(sim.world.totalFood() >= 0, "world grid must stay intact");
  assert.ok(sim.agents.every((a) => Number.isFinite(a.x) && Number.isFinite(a.y)));
});

test("act() refuses a move that would leave the world", () => {
  const cfg = makeConfig({ width: 20, height: 20 });
  const world = World.empty(cfg);
  // Make the whole world walkable land so a random walker would love to exit.
  world.water = Array.from({ length: 20 }, () => Array.from({ length: 20 }, () => false));
  const agent = new Agent(0, 0, 0, cfg, seededRng(1)); // dead centre of the NW corner
  agent.hunger = 0;
  agent.energy = 100;
  for (let i = 0; i < 300; i++) {
    agent.act(world, cfg, seededRng(i + 1234));
    assert.ok(
      world.inBounds(agent.x, agent.y),
      `act() committed an out-of-bounds position at step ${i} (${agent.x}, ${agent.y})`,
    );
    assert.ok(Number.isFinite(agent.x) && Number.isFinite(agent.y));
  }
});

test("positions stay finite (no NaN / Infinity) through repeated acts", () => {
  const cfg = makeConfig({ width: 20, height: 20 });
  const world = World.empty(cfg);
  const agent = new Agent(0, 9, 9, cfg, seededRng(7));
  agent.hunger = 0;
  agent.energy = 100;
  for (let i = 0; i < 500; i++) {
    agent.act(world, cfg, seededRng(i + 5));
    assert.ok(
      Number.isFinite(agent.x) && Number.isFinite(agent.y),
      `non-finite position at step ${i}: (${agent.x}, ${agent.y})`,
    );
  }
});
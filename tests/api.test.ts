import { test } from "node:test";
import assert from "node:assert/strict";
import { createWorldServer } from "../server.ts";

let server: Awaited<ReturnType<typeof createWorldServer>> | null = null;
let baseUrl = "";

test("server starts and serves the schema + index", async () => {
  server = createWorldServer({ port: 0 });
  const port = await server.start();
  baseUrl = `http://127.0.0.1:${port}`;

  const schemaRes = await fetch(`${baseUrl}/api/config-schema`);
  assert.equal(schemaRes.status, 200);
  const { schema } = await schemaRes.json();
  assert.ok(schema.fields.length >= 30);
  assert.ok(schema.groups.length >= 5);

  const index = await fetch(`${baseUrl}/`);
  assert.equal(index.status, 200);
  const html = await index.text();
  // The served front page is either the new React world explorer (client/dist)
  // or the V1 static lab (public/) when the client has not been built yet.
  assert.ok(
    html.includes("Experiment Lab") || html.includes("Artificial World"),
    "served index should be the lab or the world explorer",
  );
});

test("create an experiment via POST", async () => {
  const res = await fetch(`${baseUrl}/api/experiments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "API world", config: { population: 25, width: 40, height: 40 } }),
  });
  assert.equal(res.status, 201);
  const { experiment } = await res.json();
  assert.equal(experiment.name, "API world");
  assert.equal(experiment.status, "paused");
  assert.equal(experiment.initialPopulation, 25);
});

test("invalid config is rejected with 400", async () => {
  const res = await fetch(`${baseUrl}/api/experiments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Bad", config: { population: -5 } }),
  });
  assert.equal(res.status, 400);
});

test("lifecycle: start, step, pause, speed", async () => {
  const { experiment: created } = await (await fetch(`${baseUrl}/api/experiments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Life", config: { population: 20 } }),
  })).json();

  const start = await fetch(`${baseUrl}/api/experiments/${created.id}/start`, { method: "POST" });
  assert.equal((await start.json()).experiment.status, "running");

  const step = await fetch(`${baseUrl}/api/experiments/${created.id}/step`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticks: 24 }),
  });
  const stepData = await step.json();
  assert.ok(stepData.snapshot);
  assert.equal(stepData.snapshot.day, 1);

  const pause = await fetch(`${baseUrl}/api/experiments/${created.id}/pause`, { method: "POST" });
  assert.equal((await pause.json()).experiment.status, "paused");

  const speed = await fetch(`${baseUrl}/api/experiments/${created.id}/speed`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ speed: 20 }),
  });
  assert.equal((await speed.json()).experiment.speed, 20);
});

test("snapshot polling returns events, food and experiment info", async () => {
  const { experiment: created } = await (await fetch(`${baseUrl}/api/experiments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Snap", config: { population: 40, width: 40, height: 40 } }),
  })).json();

  // step a few days to generate events + food changes
  await fetch(`${baseUrl}/api/experiments/${created.id}/step`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticks: 72 }),
  });

  const poll = await fetch(
    `${baseUrl}/api/experiments/${created.id}/snapshot?afterEvent=-1&afterFoodSeq=0&afterResourceSeq=0`,
  );
  const data = await poll.json();
  assert.ok(data.snapshot);
  assert.equal(data.snapshot.agents.length, 40 * 3);
  assert.ok(Array.isArray(data.events));
  assert.ok(Array.isArray(data.food.entries));
  assert.ok(typeof data.food.foodSeq === "number");
  assert.ok(Array.isArray(data.resources.entries), "resource changes follow a cursor like food");
  assert.ok(typeof data.resources.resourceSeq === "number");
  assert.ok(data.experiment);
});

test("the UI cannot create simulation state: only observer commands exist", async () => {
  const { experiment: created } = await (await fetch(`${baseUrl}/api/experiments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Observer", config: { population: 10 } }),
  })).json();

  // Attempting to inject agents or food directly must 404 (no such route).
  const inject = await fetch(`${baseUrl}/api/experiments/${created.id}/agents`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ agents: [{ x: 1, y: 1 }] }),
  });
  assert.equal(inject.status, 404);

  // Runtime override of an immutable key is rejected.
  const bad = await fetch(`${baseUrl}/api/experiments/${created.id}/config`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ overrides: { population: 500 } }),
  });
  assert.equal(bad.status, 400);
  const badData = await bad.json();
  assert.ok(badData.rejected.includes("population"));
});

test("agent detail, world and results endpoints", async () => {
  const { experiment: created } = await (await fetch(`${baseUrl}/api/experiments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Detail", config: { population: 15 } }),
  })).json();

  const world = await (await fetch(`${baseUrl}/api/experiments/${created.id}/world`)).json();
  assert.ok(world.world.width > 0);
  assert.equal(world.world.water.length, world.world.width * world.world.height);
  assert.equal(world.world.food.length, world.world.width * world.world.height);
  assert.ok(Array.isArray(world.world.resources), "terrain exposes resource nodes");
  assert.ok(world.world.resources.length > 0, "default config spawns material resources");

  const agent = await (await fetch(`${baseUrl}/api/experiments/${created.id}/agent/0`)).json();
  assert.equal(agent.agent.id, 0);
  assert.ok(agent.agent.traits);

  const results = await (await fetch(`${baseUrl}/api/experiments/${created.id}/results`)).json();
  assert.equal(results.result.initialPopulation, 15);
  assert.ok(Array.isArray(results.timeline));

  const config = await (await fetch(`${baseUrl}/api/experiments/${created.id}/config`)).json();
  assert.equal(typeof config.config.seed, "number");
});

test("restart resets the world and stays deterministic", async () => {
  const { experiment: created } = await (await fetch(`${baseUrl}/api/experiments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Restart", config: { population: 20, seed: 31337 } }),
  })).json();

  const runOnce = async () => {
    // Step while paused: the server pump only advances RUNNING experiments,
    // so this stays free of asynchronous timing races.
    await fetch(`${baseUrl}/api/experiments/${created.id}/step`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticks: 48 }),
    });
    const snap = await (await fetch(`${baseUrl}/api/experiments/${created.id}/snapshot`)).json();
    return snap.snapshot.agents.join(",");
  };

  const first = await runOnce();
  await fetch(`${baseUrl}/api/experiments/${created.id}/restart`, { method: "POST" });
  const second = await runOnce();
  assert.equal(first, second, "restart must reproduce the same world");
});

test("run-until allDead completes the experiment", async () => {
  const { experiment: created } = await (await fetch(`${baseUrl}/api/experiments`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: "Doomed",
      config: { population: 5, initialFood: 0, foodRegrowthPerDay: 0, width: 20, height: 20 },
    }),
  })).json();

  await fetch(`${baseUrl}/api/experiments/${created.id}/run-until`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ spec: { operator: "and", conditions: [{ metric: "population", op: "<=", value: 0 }] } }),
  });
  await fetch(`${baseUrl}/api/experiments/${created.id}/start`, { method: "POST" });

  let info = { status: "running" };
  for (let i = 0; i < 40 && info.status === "running"; i++) {
    // Drive through the step endpoint (server pump also runs in background).
    await fetch(`${baseUrl}/api/experiments/${created.id}/step`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticks: 24 }),
    });
    const infoRes = await fetch(`${baseUrl}/api/experiments/${created.id}`);
    info = (await infoRes.json()).experiment;
  }
  assert.equal(info.status, "completed");
});

test("unknown experiment id returns 404", async () => {
  const res = await fetch(`${baseUrl}/api/experiments/does-not-exist`);
  assert.equal(res.status, 404);
});

test("server stops cleanly", async () => {
  assert.ok(server);
  await server.stop();
  server = null;
});
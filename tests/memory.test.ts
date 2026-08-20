import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { Agent } from "../agent.ts";
import { remember, hasMeaningfulMemory } from "../memory.ts";
import { seededRng } from "../rng.ts";

function agent() {
  return new Agent(0, 0, 0, makeConfig({}), seededRng(1));
}

test("memories are created with a timestamp", () => {
  const a = agent();
  remember(a, { type: "meeting", importance: 30, relatedAgentId: 5, description: "Met someone" }, 100, makeConfig({}));
  assert.equal(a.memories.length, 1);
  assert.equal(a.memories[0]!.day, 100);
  assert.equal(a.memories[0]!.type, "meeting");
  assert.equal(a.memories[0]!.relatedAgentId, 5);
});

test("memory capacity is enforced", () => {
  const cfg = makeConfig({ memoryCapacity: 3 });
  const a = agent();
  for (let i = 0; i < 10; i++) {
    remember(a, { type: "x", importance: i, relatedAgentId: null, description: "" }, i, cfg);
  }
  assert.equal(a.memories.length, 3);
});

test("low-importance memories are removed first", () => {
  const cfg = makeConfig({ memoryCapacity: 3 });
  const a = agent();
  const imps = [10, 20, 5, 90, 15];
  for (let i = 0; i < imps.length; i++) {
    remember(a, { type: "x", importance: imps[i]!, relatedAgentId: null, description: `m${i}` }, i, cfg);
  }
  assert.deepEqual(
    a.memories.map((m) => m.importance).sort((x, y) => x - y),
    [15, 20, 90],
    "the lowest-importance memories should have been pruned",
  );
});

test("important memories survive a flood of trivia", () => {
  const cfg = makeConfig({ memoryCapacity: 2 });
  const a = agent();
  remember(a, { type: "death", importance: 95, relatedAgentId: 1, description: "" }, 0, cfg);
  for (let i = 0; i < 20; i++) {
    remember(a, { type: "x", importance: 1, relatedAgentId: null, description: "" }, i, cfg);
  }
  assert.ok(a.memories.some((m) => m.type === "death"), "the important memory should persist");
});

test("hasMeaningfulMemory respects the effect threshold", () => {
  const cfg = makeConfig({ memoryEffectThreshold: 50 });
  const a = agent();
  remember(a, { type: "help", importance: 60, relatedAgentId: 7, description: "" }, 0, cfg);
  remember(a, { type: "greet", importance: 5, relatedAgentId: 9, description: "" }, 0, cfg);
  assert.ok(hasMeaningfulMemory(a, 7, cfg));
  assert.ok(!hasMeaningfulMemory(a, 9, cfg));
});
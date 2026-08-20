import { test } from "node:test";
import assert from "node:assert/strict";
import { makeConfig } from "../config.ts";
import { World } from "../world.ts";
import { seededRng } from "../rng.ts";

const config = makeConfig({ width: 30, height: 30, initialFood: 200, seed: 7 });
const world = new World(config, seededRng(config.seed));

test("world boundaries", () => {
  assert.ok(world.inBounds(0, 0));
  assert.ok(world.inBounds(29, 29));
  assert.ok(!world.inBounds(30, 0));
  assert.ok(!world.inBounds(-1, 0));
  assert.ok(!world.inBounds(0, -1));
});

test("every cell is exactly land or water", () => {
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      assert.equal(world.walkable(x, y), !world.water[y][x]);
    }
  }
});

test("water and out-of-bounds cells are not walkable", () => {
  let foundWater = false;
  for (let y = 0; y < world.height && !foundWater; y++) {
    for (let x = 0; x < world.width && !foundWater; x++) {
      if (world.water[y][x]) {
        foundWater = true;
        assert.ok(!world.walkable(x, y));
      }
    }
  }
  assert.ok(foundWater, "test world should contain some water");
  assert.ok(!world.walkable(-5, 0));
  assert.ok(!world.walkable(0, 100));
});

test("initial food count is exact and never on water", () => {
  assert.equal(world.totalFood(), 200);
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      if (world.food[y][x] > 0) assert.ok(!world.water[y][x]);
    }
  }
});

test("eating removes food and cannot take more than exists", () => {
  const e = World.empty(makeConfig({ width: 10, height: 10 }));
  e.food[3][4] = 5; // food at cell (x=4, y=3)
  assert.equal(e.eatFoodAt(4, 3, 2), 2);
  assert.equal(e.food[3][4], 3);
  assert.equal(e.eatFoodAt(4, 3, 100), 3);
  assert.equal(e.food[3][4], 0);
});

test("food regrows on land cells up to the cap", () => {
  const e = World.empty(makeConfig({ width: 10, height: 10 }));
  const cfg = makeConfig({ foodRegrowthPerDay: 1.0 });
  e.regrowFood(cfg, seededRng(1));
  assert.equal(e.totalFood(), 10 * 10); // every land cell gained exactly 1
});

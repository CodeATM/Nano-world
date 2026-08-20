# Architecture

This document explains **what the simulation is made of**, **why each file
and function exists**, and **how everything fits together**. It is the
map for reading the code: every function is documented with the reason it
was created and the case it serves.

---

## 1. The core idea

We do not write rules like *"if population > 100, create a village"*. We
write rules like *"people get hungry"*, *"food exists somewhere"*,
*"people can move"* — and let any civilization-shaped outcome emerge on
its own.

The entire project is built around one loop:

```
WORLD
  ↓
People perceive the world        (they can see food within a small radius)
  ↓
People make decisions            (seek food / rest / wander)
  ↓
People act                       (move, eat)
  ↓
Actions modify the world         (food is consumed, positions change)
  ↓
Time advances                    (1 tick = 1 hour)
  ↓
World changes                    (food regrows at the end of each day)
  ↓
People react
  ↓
repeat
```

This loop is not hidden behind abstractions. It is literally written in
`simulation.tick()`.

---

## 2. The time model

| Unit  | Meaning                       | Default |
| ----- | ----------------------------- | ------- |
| tick  | smallest step, 1 hour         | 24/day  |
| day   | 24 ticks                      |         |
| year  | 365 days                      |         |

Simulation time is **completely independent from real time**. Calling
`sim.tick()` 24 times simulates one day in milliseconds. `sim.run(365)`
simulates a full year. We can run 1 day, 10 years, or 1000 years without
waiting.

**Why this matters:** every rule is written as a *per-day* amount
(e.g. "hunger rises 12 per day") and converted to a *per-tick* amount
inside the rules. This keeps the config human-readable and lets us scale
time without rewriting logic.

---

## 3. Determinism

All randomness in the entire simulation flows through **one** seeded
generator (mulberry32). The same seed + same config → the same world, the
same decisions, the same deaths, byte-for-byte.

Nothing uses `Math.random()`. Every file that needs randomness receives
the shared `rng` object as an argument. This is what makes experiments
scientific:

```
Experiment A: seed 12345, initialFood 500, population 100
Experiment B: seed 12345, initialFood 200, population 100
```

Any difference in outcome is caused *only* by the changed variable.

---

## 4. File-by-file documentation

### 4.1 `config.ts` — the rules as data

**Why it exists:** no behavior value may be hardcoded in logic. If you
want to change how the world works, you change data, not code.

| Symbol            | Kind       | Purpose                                                          |
| ----------------- | ---------- | ---------------------------------------------------------------- |
| `Config`          | interface  | The complete, typed list of every tunable value.                 |
| `DEFAULT_CONFIG`  | constant   | The baseline world. Defaults are chosen so the simulation runs.  |
| `makeConfig()`    | function   | Builds a config from defaults + overrides. Used by the CLI and tests. |

**`makeConfig(overrides)`** was created so experiments can tweak one value
without spelling out the whole config. It silently ignores `undefined`
entries, so callers can pass `{ seed: 42, initialFood: 200 }` and get a
full, valid config back.

---

### 4.2 `rng.ts` — one seed, one sequence

**Why it exists:** reproducibility requires a *seedable* random source.
JavaScript's `Math.random()` cannot be seeded, so it is banned here.

| Symbol            | Kind       | Purpose / use case                                        |
| ----------------- | ---------- | --------------------------------------------------------- |
| `RNG`             | type       | An opaque generator: `() => number` in `[0, 1)`.          |
| `seededRng(seed)` | function   | Creates the generator (mulberry32). Terrain, food, people, decisions, sickness, aging — all draw from this. |
| `randomInt(rng,min,max)` | function | Whole numbers, e.g. random cells, blob walk steps. |
| `uniform(rng,min,max)` | function | Fractions, e.g. starting hunger, health, age. |
| `chance(rng,p)`   | function   | Returns true with probability `p`. Used for sickness, regrowth, death rolls. |
| `choice(rng,arr)` | function   | One random element. Used for wander directions. |
| `shuffled(rng,arr)` | function | Randomly ordered copy. Used so movement has no directional bias. |

---

### 4.3 `world.ts` — the grid

**Why it exists:** agents need places to be, things to stand on, and food
to find. The world is a rectangular grid of cells; every cell is water or
land, and land cells hold food.

| Symbol                   | Kind       | Purpose / use case                                              |
| ------------------------ | ---------- | --------------------------------------------------------------- |
| `World` class            | class      | Owns the two grids (`water`, `food`) and answers all world questions. |
| `constructor(config, rng)` | function | Builds the world: terrain, then food. The seed makes it reproducible. |
| `World.empty(config)`    | static fn  | **Test helper.** Returns an all-land, no-food world so tests can place food/walls precisely. |
| `#generateTerrain()`     | private    | Drops short random-walk "blobs" of water until ~`waterFraction` of the grid is water. Produces connected lakes, not dots. |
| `#spawnFood()`           | private    | Scatters `initialFood` units onto random land cells, respecting the per-tile cap. |
| `inBounds(x, y)`         | method     | "Is this coordinate inside the world?" Agents must never leave. |
| `isWater(x, y)`          | method     | "Is this cell a lake?" |
| `walkable(x, y)`         | method     | "Can a person stand here?" = in bounds and not water. Used by all movement. |
| `agent.act()` move guard | method     | Movement is committed only if the resulting cell is `walkable` and finite — a defense-in-depth boundary check at the commit site (`agent.ts`), so a person can never leave the world even if `decideMove` regressed. |
| `sim.validateWorldBounds()` | method   | Dev-time invariant check (V1 Final §57-58): returns every living agent that is out of bounds or holds a non-finite position. `endDay()` logs any violations; `tests/worldbounds.test.ts` proves no agent escapes after 1/2/10/100 days, from near-corner starts, or under long migration runs. |
| `foodAt(x, y)`           | method     | "How much food is on this cell?" Used by perception and eating. |
| `totalFood()`            | method     | "How much food exists in the whole world?" For statistics. |
| `randomLandCell(rng)`    | method     | A random valid place to stand. Used to place the 100 people. |
| `eatFoodAt(x, y, amount)`| method     | Removes food from a cell, returning how much was removed. Called when a person eats. Records a food change for observers. |
| `regrowFood(config, rng)`| method     | Once per day: each land cell has a small chance to grow one food. Makes the world renewable. Records the changed cells. |
| `drainFoodChanges()`     | method     | Returns the food cells changed since the last call and clears the list. **Observation-only:** consumes no randomness, so the viewer can track food without resending the whole grid — and without disturbing determinism. |
| `resources`              | field      | The material resource nodes (wood/stone). Spawned by `spawnResourceNodes`. |
| `resourceIndex`          | private    | Bucketed spatial hash (`RESOURCE_CELL` = 8 cells) so "nearest node" is looked up from a few buckets, not by scanning every node. |
| `getResource(id)`        | method     | Looks a node up by id (used by agents holding a `gatherTargetId`). |
| `totalResource(type)`    | method     | Sums a resource type across every node (wood/stone totals for stats). |
| `nearestResource(x,y,range)` | method | The closest non-depleted material node within a Manhattan range, preferring wood over stone on ties. Powers gathering. |
| `gatherResource(node, amount)` | method | Removes up to `amount` from a node (clamped to what remains) and records a resource change. |
| `regrowResources(config, rng)` | method | Once per day each node regrows toward its maximum (`regenPerDay`, plus a fractional chance). Stone regenerates 0 by default, so deposits genuinely run out — that scarcity drives trade and travel. |
| `drainResourceChanges()` | method     | Returns the resource quantity changes since the last call. Mirror of `drainFoodChanges` for the resource cursor. |
| `hasResourceType(type)`  | method     | Whether a material resource exists at all (used by tests). |

**Why water at all?** Water creates *obstacles* — places you cannot walk.
That single rule makes food reachable-or-not, and distance matter. Without
obstacles the world is a featureless plane and nothing interesting
happens.

**Why regrowth?** A fixed pile of food guarantees extinction. Regrowth is
a *renewable condition* that creates the possibility of long-term
survival. Set `foodRegrowthPerDay: 0` for a pure depletion experiment.

**Why material resources at all?** Food alone makes a world of *survival*.
Wood and stone — finite, unevenly clustered, and slow to regrow — make a
world of *choices*: where to live, whether to travel, and what to exchange.
The uneven geography is the pressure that makes migration and trade happen.

---

### 4.3.1 `resource.ts` — the generic resource model

**Why it exists:** "a resource" should be one idea, not three special
cases. The model is deliberately generic: any future material (water, ore,
fuel) only needs a type and a spawn rule.

| Symbol              | Kind      | Purpose / use case                                      |
| ------------------- | --------- | ------------------------------------------------------- |
| `ResourceType`      | type      | `"food" | "wood" | "stone"` — extensible.               |
| `RESOURCE_TYPES`    | constant  | Stable iteration order.                                 |
| `RESOURCE_LABELS`   | constant  | Human labels for events and stats.                      |
| `MATERIAL_RESOURCE_TYPES` | constant | The node-based resources (wood, stone); food stays grid-based. |
| `ResourceNode`      | interface | One patch: fixed position, fractional `quantity` toward a `maximumQuantity`, `regenPerDay`. |
| `spawnResourceNodes(config, world, rng)` | function | Splits `woodAmount`/`stoneAmount` into a few clusters; each cluster scatters several nodes around a random land cell. All rng use is seeded → reproducible layout. |

**Why clusters, not a uniform sprinkle?** Uniform resources mean no reason
to move or trade. Clusters create resource-rich and resource-poor regions,
and that difference is what drives the economy of the world.

---

### 4.4 `agent.ts` — the person

**Why it exists:** a person is a body plus the social and genetic material
Phase 2 adds. It owns the "perceive → decide → act" turn and the life-stage
rules (child/adult/elder).

| Symbol                   | Kind       | Purpose / use case                                              |
| ------------------------ | ---------- | --------------------------------------------------------------- |
| `Move` type              | type       | `{dx, dy}` step, or `null` to stay. The only way an agent moves. |
| `ActionResult` interface | type       | `{moved, ate, gathered, discovered}` — lets the simulation count meals and emit resource events. |
| `Agent` class            | class      | One person: `id, x, y, alive, sick, age, health, hunger, energy, resting`, plus Phase 2: `sex, parents, children, partner, traits, memories, relationships, generation`; plus Phase 3: `inventory, migrationTarget, gatherTargetId, discoveredNodes, gatheredToday, tradeCounts`. |
| `constructor(id,x,y,config,rng)` | function | Randomly assigns starting age/health/hunger/energy, sex, and random traits. |
| `Agent.newborn(...)`     | static fn  | **Factory for babies:** age 0, fresh body stats, inherited traits, assigned generation. Keeps the constructor for starting adults. |
| `isChild/isAdult/isElder/ageStage` | methods | Life stages from `adultAge`/`elderAge`. Drives child behavior and stats. |
| `nearestLivingParent()`  | method     | The closest still-alive parent. Children use this to stay with the family. |
| `familyCenter()`         | method     | The centre of mass of living close family (partner, young children, parents). Migration weighs this to keep families together. |
| `act(world,config,rng)`  | method     | One action turn: decide → move → gather/harvest → eat. Returns everything the simulation needs to observe. |
| `decideMove(...)`        | method     | The decision chain (see below). Sets the `resting` flag. |
| `findNearestFood(...)`   | method     | Scans every cell within `viewRadius` for the closest food. Returns `null` if none visible. **This is the "perceive" step.** |
| `stepToward(tx,ty,...)`  | method     | Takes one step closer to a target, never onto water; falls back to wandering if blocked. |
| `chooseRandomMove(...)`  | method     | One random step onto a neighbouring land cell; `null` if boxed in. |
| `currentGatherNode(...)` | method     | The material node this person is working, picking a new one if the last was depleted or out of scan range. |
| `discoverTarget(...)`    | method     | The node this person just decided to work (for one-time "discovered" events). Pure read, no rng. |
| `gather(world,config)`   | method     | Takes a fractional step of gathering (`gatherRatePerDay / ticksPerDay`) from a node in range, adding to the inventory. Returns the amount. |
| `harvest(world,config)`  | method     | Stores ground food into the inventory when not hungry and below `foodTargetStock`. This is what makes food a *tradable* resource. |
| `eat(world,config)`      | method     | If hungry enough: stored food first, then food on the ground. Stored food lets people carry meals and trade them. |
| `resourceCount/addResource/removeResource/hasCapacity/totalCarried` | methods | Generic inventory: per-type counts, clamped adds, capped removes, capacity checks. |
| `describe()`             | method     | `"Agent #42 (12,7)"` — used in events, stats, and the CLI. |

**The decision chain** (`decideMove`), in priority order:

```
If hungry enough AND food is right here   -> stay, eat
If very hungry AND food is within sight   -> walk toward it
If low on energy                          -> rest in place
If a child:
  - far from a living parent              -> follow the parent
  - very hungry (starving, no food seen)  -> search on its own
  - near a living parent                  -> rest with the family
If migrating (a destination was chosen today)
  - arrived                              -> settle in place
  - else                                 -> walk toward it
If gathering (not hungry, has capacity):
  - food stock below target AND food here -> stay, harvest
  - node in range                        -> stay, gather
  - node in scan range                   -> walk toward it
Otherwise                                 -> wander
```

**Why the child rules?** Children are the whole point of Phase 2 — they
must not be left to die. Two bugs taught us the shape of these rules:

1. A child glued to a well-fed parent would **starve in place** (it rested
   while its hunger rose). So a *starving* child leaves the family to
   search for food.
2. A child chasing a moving parent could **never catch up**, so it burned
   energy forever and died of exhaustion. So the rest rule comes *before*
   the follow rule: an exhausted child stops to recover.

**Why limited perception?** The person cannot see the whole world — only
food within `viewRadius` cells. People starve not because food doesn't
exist, but because *they cannot see it*. That is a rule-driven reason to
move, not a scripted one.

**Why greedy movement, no pathfinding?** Pathfinding is over-engineering.
`stepToward` reduces the distance by one cell per tick, around obstacles,
sometimes wandering if stuck.

**Why can multiple people share a cell?** Collision handling is
unnecessary complexity. People can share a cell; nothing needs it to be
otherwise — and families literally cluster on the same food tile.

---

### 4.5 `rules.ts` — the body's rules

**Why it exists:** decisions live in `agent.ts`; *consequences* live here.
This split keeps the two concerns separate: what a person *chooses* is not
the same as what their body *does*.

| Symbol         | Kind       | Purpose / use case                                        |
| -------------- | ---------- | --------------------------------------------------------- |
| `DeathCause`   | type       | `"health reached zero" \| "starvation" \| "old age" \| null` |
| `tick(agent, config, rng)` | function | Applies one hour of body rules: aging, hunger, energy, sickness, health damage, health recovery, then death checks. Returns the cause if the person died. |

`tick` is a pure-ish function: it mutates the agent and *returns the death
cause* instead of deciding anything itself. If a death occurs it sets
`agent.alive = false` as well — one place owns life/death, which makes it
easy to reason about and test.

**Trait modifiers:** every body rate is read through the person's traits
(`const t = agent.traits`). Each trait is a multiplier that makes the
person a little better (positive) or worse (negative) than the baseline.
Hunger resistance lowers hunger gain, movement lowers move cost, health
softens damage, energy improves rest gain, fertility improves the chance
of conceiving. With all traits zeroed, the rates are exactly the config
values — which is how the exact-rate tests stay exact.

---

### 4.5.1 `memory.ts` — the personal record

**Why it exists:** relationships need a reason to last. A memory is what
makes an encounter *mean* something later.

| Symbol                    | Kind      | Purpose / use case                                      |
| ------------------------- | --------- | ------------------------------------------------------- |
| `Memory` interface        | type      | `{type, day, importance, relatedAgentId, description}`. |
| `remember(agent, mem, day, config)` | function | Adds a memory and prunes to `memoryCapacity`. |
| `prune(...)` (internal)   | function  | Keeps capacity; drops the lowest-importance memories first. |
| `hasMeaningfulMemory(agent, agentId, config)` | function | True if the agent holds a memory of that person at/above `memoryEffectThreshold`. |

**Why importance and pruning?** People forget. Without a cap, every
greeting would be remembered forever and memory would grow without bound.
Important events (a birth, a death, a partnership) survive; small talk
falls away. A surviving "meaningful" memory slows relationship decay —
you stay fond of someone you remember well.

---

### 4.5.2 `traits.ts` — inheritance

**Why it exists:** children should resemble their parents. Five numbers
per person, inherited from both parents with occasional mutation.

| Symbol                     | Kind       | Purpose / use case                                      |
| -------------------------- | ---------- | ------------------------------------------------------- |
| `Traits` interface         | type       | `{health, hungerResistance, movement, energy, fertility}`, each clamped to `[traitMin, traitMax]`. |
| `TRAIT_KEYS`               | constant   | The five trait names — a single source of truth for iterating. |
| `zeroTraits()`             | function   | All zeros. **Test helper** for exact-rate checks.        |
| `randomTraits(config, rng)`| function   | Starting population traits: random within `±traitStartSpread`. |
| `inheritTraits(a, b, config, rng)` | function | Child = parent average per trait, then each trait independently mutates with chance `traitMutationChance` by up to `traitMutationStrength`, clamped. |
| `formatTraits(traits)`     | function   | Human-readable line for inspection.                      |

**Why a small spread at birth?** Everyone starts near average
(`±0.1`); differences come mostly from inheritance. The spread only
creates the *initial* variety that inheritance then amplifies.

---

### 4.5.3 `relationships.ts` — directed bonds

**Why it exists:** "A likes B" is not the same as "B likes A", and kinship
bonds should be stickier than casual friendship. Relationships are a
**directed** list: each agent holds their own feelings toward others.

| Symbol                   | Kind      | Purpose / use case                                      |
| ------------------------ | --------- | ------------------------------------------------------- |
| `RelationshipType` type  | type      | `parent | child | sibling | partner | friend`.           |
| `Relationship` interface | type      | `{agentId, type, strength}` (0–100).                     |
| `getRelationship(agent, id)` | function | Find the relationship, or `null`.                      |
| `relationshipStrength(agent, id)` | function | Convenience: 0 when there is no relationship.       |
| `setRelationship(agent, id, type, strength)` | function | Set or overwrite.               |
| `adjustRelationship(agent, id, amount)` | function | Change strength, clamped 0–100.                 |
| `decayRelationships(agent, config)` | function | Each day: friends lose `relationshipDecayRate`, family loses `familyDecayRate`. A meaningful memory of the other person halves the decay. |

**Why "family" decays slower?** Parents and siblings should stay close
almost automatically; friendship needs upkeep. The directed design also
lets unrequited love exist — one side's feelings can outlast the other's.

---

### 4.5.4 `society.ts` — the daily social phase

**Why it exists:** reproduction, partnership, and interaction are *social*
rules — they happen once per day, between people, and are deliberately kept
out of the per-tick body rules.

| Symbol                | Kind       | Purpose / use case                                      |
| --------------------- | ---------- | ------------------------------------------------------- |
| `dailySocialPhase(sim)` | function | Runs the three daily steps in order: interactions → partnerships → reproduction. |
| `buildIndex(sim, cellSize?)` | function | A cheap spatial hash: cell → agents, so "who is nearby" is O(nearby), not O(n). The cell size defaults to the interaction range; trade passes its own range. |
| `findNearby(sim, agent, index)` | function | All alive agents within `relationshipInteractionRange` cells. |
| `findNearbyWithin(sim, agent, index, range)` | function | All alive agents within an arbitrary Manhattan range (used by trade). |
| `interactions(sim, index)` | function | Each alive agent, with chance `interactionProbabilityPerDay`, interacts with a random nearby agent. |
| `interact(sim, a, b)` | function   | One meeting: both sides' relationship grows by the interaction's value; both remember it. |
| `partnerships(sim, index)` | function | A single adult with no partner chooses the nearby compatible (opposite sex, not family) adult they like most (strength ≥ `partnerThreshold`). |
| `reproduction(sim)`   | function   | Each partner pair that is adult, old enough, healthy enough, and unrelated may have a child, probability scaled by the couple's fertility trait. |
| `isFamily(a, b)`      | function   | **Blood** relation only: parent/child/sibling (shared parent). Partners are NOT "family" for this check. |
| `dailyTrade(sim)`     | function   | **Phase 3.** Each alive person, at most once a day, finds a nearby person with something they need and trades directly (no money). |
| `tryTrade(sim, a, b)` | function   | One bilateral exchange: A gives what B needs and B gives what A needs, both capped by inventory and `tradeMaxAmount`. Returns whether a trade happened. |
| `needOf(agent, type, sim)` / `surplusOf(agent, type, config)` | functions | How badly a person needs a resource (0..1+, boosted by scarcity as the world runs out) and how much they carry above their target. Both must be positive for a trade to happen — nobody is forced. |
| `recordTrade(sim, a, b, give, want, gotA, gotB)` | function | Counts the trade, records the pair, grows both relationships, and writes a "trade" memory + `trade_completed` event on both sides. |

**Why interactions and partnerships, not instant coupling?** "Falling in
love" must be earned through repeated contact. Meeting builds strength;
only strength above the threshold becomes a partnership. This is the
rule-driven version of *romance*.

**Why a spatial index?** Naively comparing every pair every day is
O(n²) and grows unbounded as the population does. A 3×3-ish hash makes
"who is close" cheap, so a world of thousands is still fast.

**Why `isFamily` is blood-only?** This was an actual bug: treating
*partners* as "family" made `reproduction` refuse every real couple — the
world had zero births. Family here means *who you may not reproduce with*:
parents, children, and siblings.

**Why bilateral, benefit-checked trade, no money?** Money is Phase 4+.
Before that, exchange must *benefit both sides or it doesn't happen*.
`needOf` and `surplusOf` make the deal voluntary on both sides; the
scarcity boost means a depleting resource genuinely becomes more valuable,
so worlds with running-out resources trade harder. Every trade also
deepens a relationship and a memory — trade is a *social* act, not just an
economic one.

---

### 4.5.5 `regions.ts` — the shared region grid

**Why it exists:** migration and settlements both need to reason about
"parts of the map" rather than individual cells. A coarse grid of regions
is the shared vocabulary.

| Symbol                    | Kind      | Purpose / use case                                      |
| ------------------------- | --------- | ------------------------------------------------------- |
| `regionKeyOf(x, y, size)` | function | The region a coordinate belongs to (`"rx,ry"`).         |
| `regionCenter(key, size)` | function | The centre cell of a region (where a settlement marker is drawn). |
| `populationByRegion(agents, size)` | function | Living people per region.                        |
| `foodByRegion(world, size)` | function | Total food per region.                               |
| `resourceByRegion(world, size)` | function | Total material resource quantity per region.     |
| `maxOf(map)`             | function   | The largest value (for normalising scores).            |

---

### 4.5.6 `migration.ts` — why and where people move

**Why it exists:** survival is local; the good land may be somewhere else.
Migration is a *daily decision*, never a teleport: a person weighs where
they are against candidate locations and, if a clearly better place exists,
sets a destination they then simply walk toward over several days.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `considerMigrations(sim)` | function | The daily step: for every living adult not already travelling, decide whether to move and where. Skips when `migrationEnabled = 0`. |
| `migrateIfBetter(sim, agent, ctx)` | function | Scores the current location; if below `migrationThreshold`, scans a coarse grid of walkable candidates and picks the best score. |
| `locationUtility(sim, agent, x, y, ctx)` | function | Weighted utility of a location: food + resources − distance − crowding + family pull, each normalised 0..1. |
| `regionLabel(sim, x, y)` / `regionCenterOf(sim, x, y)` | functions | Observer helpers for the inspector (region names/centres). |

The utility function is deliberately crude and fully deterministic (it
consumes **no randomness**, so migration never disturbs reproducibility):

```
score = foodWeight·food + resourceWeight·resources
        − distanceWeight·distance − crowdingWeight·crowding
        + familyWeight·familyPull
```

Family-aware: people with a partner, young children or living parents pull
their utility toward the family's centre of mass — *influence, not
control*. They can leave; they just rarely do while the family is happy.

---

### 4.5.7 `settlements.ts` — settlement *detection*

**Why it exists:** to watch society form without scripting it. There is no
"if N people, make a village" rule anywhere. The engine only *recognises*
that a group of people has stayed together: a region above
`settlementMinPopulation` for `settlementPersistenceDays` consecutive days
is recorded as a settlement — a pure observation that changes nothing
about the people's behaviour.

| Symbol                | Kind       | Purpose / use case                                      |
| --------------------- | ---------- | ------------------------------------------------------- |
| `Settlement` interface| type       | `{id, regionKey, x, y, population, foundingDay, resourceAccess, populationHistory, lowDays, dissolvedDay}`. |
| `updateSettlements(sim)` | function | The daily step: tracks qualifying days per region, forms a settlement when persistence is reached, and dissolves one after `settlementDissolutionDays` below the minimum. Emits `settlement_detected` / `settlement_dissolved`. |

**Why detect rather than create?** Scripted creation ("20 people → village")
is a *plot*, not an emergent outcome. Detection keeps the engine honest:
a settlement is only ever the *consequence* of people choosing to live
together, and it dissolves just as organically when they drift apart.

---

### 4.5.8 `trust.ts` + `skills.ts` — the social + economic fabric (Phase 4/5)

**Why they exist:** groups need something to form *from* (trust), and
technology needs something to build *on* (skills). Both are per-agent
numbers with decay and clamping.

| Symbol                    | Kind      | Purpose / use case                                      |
| ------------------------- | --------- | ------------------------------------------------------- |
| `adjustTrust(agent, id, amount)` | function | Change one directed trust value, clamped to [0, 100]; zero values are removed so the map stays small. |
| `decayTrust(agent, config)` | function | Daily trust decay toward zero (runs in `endDay`).       |
| `averageTrustToward(agent, id, sim)` | function | Mean of the two directed bonds — how close two people are. |
| `gainSkill` / `loseSkill` / `skillLevel` / `topSkill` | functions | Skills are a `Partial<Record<SkillKey, number>>`; `skillLevel` is 0 for an absent skill. Skills clamp to [0, 100]. |

**Why trust on top of relationships?** Relationships record *who you know*
and *how strong the bond is*; trust is the *daily, directed* currency that
cooperation spends. Groups key off `relationshipStrength` for formation, but
cooperation rewards trust — the two scales serve different decisions.

---

### 4.5.9 `groups.ts` — the social unit (Phase 4)

**Why it exists:** civilisation is groups first, cities later. A group is a
bounded set of people who trust each other, share resources, and make
decisions. It is always *observed*, never scripted.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `Group` interface       | type      | `memberIds`, `cohesion`, `influence`, `leaderId`, `governanceModel`, `rules`, `diplomacy`, `territory`, `resources`, `conflictIds`, lifecycle fields. |
| `updateGroups(sim)`     | function  | Daily: prune dead members, absorb/expel members, detect new groups, re-centre, pool resources, recompute cohesion/influence/leader/decision every `groupCohesionRecomputeDays`, split/merge, then run cooperation. |
| `relationshipComponents(agents, bond)` | function | Connected components of the local relationship graph above a bond strength (blood family always bonds). **Adjacency DFS over actual relationships**, so the daily cost is O(total bonds) per region — never O(n²). |
| `createGroupFrom(sim, members)` | function | The one way a group is born: a detected cluster of ≥ `groupMinSize` bonded, ungrouped people. |
| `cooperation(sim)`      | function  | Group members help each other at a per-day cost: feed starving members, help gather, protect children. Helping costs energy and grows trust on both sides — cooperation is never free. |
| `groupSharingActive(sim, group)` | function | Whether the group is sharing food right now (governance reads this). |

**Performance rule:** `updateMembership` scans all agents for each group, so
group *count* must stay bounded. Three invariants keep it there: dead members
are pruned, a group below `groupMinSize` dissolves, and `detectNewGroups`
never recruits people who already belong to another group (a bug that once
let 460 of 563 agents belong to several groups at once).

---

### 4.5.10 `governance.ts` — who decides (Phase 4)

**Why it exists:** a group with members must decide as one, and the way it
decides should follow from its `governanceModel`, not be scripted.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `computeInfluence(agent, group, sim)` | function | Influence = base + resources + skill, bounded and clamped. |
| `recomputeInfluence(sim, group)` | function | Refresh every member's influence for the group.        |
| `chooseLeader(sim, group)` | function | The most influential living member becomes the leader. |
| `evaluateDecision(sim, group, proposal)` | function | Agreement threshold depends on the model: `consensus` needs everyone, `majority` needs > half, `influence` weights votes by influence. |
| `groupDecision(sim, group)` | function | The group picks a proposal (share food, restrict sharing, expand) and records the outcome in `recentSuccesses`/`recentFailures`, which feed cohesion. |

---

### 4.5.11 `territory.ts` + `conflict.ts` — space and war (Phase 4)

**Why they exist:** two groups near each other need *space* to disagree
about. Territory is a set of cells a group defends; conflict is what happens
when the claims overlap.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `updateTerritory(sim)`  | function  | Daily: each group claims cells around its centre; strong groups expand, weak groups shrink. |
| `overlappingCells(a, b)` | function | The shared cells of two territories. Empty = no dispute. |
| `updateConflicts(sim)`  | function  | Finds rival group pairs with overlapping claims, creates conflicts (capped at `MAX_CONFLICTS`), advances their stage, fights and resolves them. |
| `conflictBetween(sim, a, b)` | function | The open conflict between two groups, if any.         |

A conflict escalates `tension → dispute → threat → confrontation`, each
stage lasting `conflictEscalationDays`. Fighting injures members and damages
the relationship between the groups; resolution hands the disputed cells to
the stronger side. The `MAX_CONFLICTS` cap is enforced **during** creation,
so one day can never spawn a runaway backlog.

---

### 4.5.12 `diplomacy.ts` — relations between groups (Phase 4)

**Why it exists:** groups are social beings too. `dailyDiplomacy` drifts each
group's feelings toward its neighbours from what actually happened:
conflicts sour them, sharing and success warm them. `isAllied` lets an
alliance *prevent* a war from starting.

---

### 4.5.13 `knowledge.ts` — knowledge, teaching, technology (Phase 5)

**Why it exists:** knowledge is the only resource that can be *lost*. A
concept is discovered when someone practices enough to stumble on it, spreads
person-to-person, and disappears forever when its last carrier dies without
teaching it — so a civilization's knowledge is genuinely fragile.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `KNOWLEDGE_CONCEPTS`    | constant  | A small set of concepts, each with prerequisites (`fire_use` → `woodcraft` → …). |
| `TECHNOLOGIES`          | constant  | Techniques that need knowledge *and* skill (`better_tools` = woodcraft + stone_working + crafting ≥ 30). |
| `discoverableConcepts(agent)` / `reachableTechnologies(agent)` | functions | What this person is ready to find/invent, from their state alone. |
| `knowledgeDailyPhase(sim)` | function | Daily: skills grow from what you did today (and decay otherwise), practice may discover knowledge, holders teach trusted neighbours, and whoever meets a technology's requirements invents it. |
| `checkKnowledgeAndTechLoss(sim)` | function | **Yearly**: any concept/technology with no living carrier is logged as lost — once per simulation, tracked in per-simulation sets. |
| `gatherMultiplier` / `storedFoodMultiplier` / `harvestMultiplier` / `travelCostMultiplier` / `medicineEffects` | functions | The *real* consequences: a person who invents better tools gathers faster, preserved food lasts longer, farmers harvest more, navigators travel cheaper, medics heal faster. |

---

### 4.5.14 `language.ts` — shared symbols (Phase 5)

**Why it exists:** a group that speaks differently is a group that drifts
apart. Vocabulary is per-agent symbols per concept; languages are *detected*
clusters of people whose vocabulary matches.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `languageDailyPhase(sim)` | function | Daily: people interact, exchange symbols (the more influential speaker's symbol wins), spread to newborns, and new languages are detected from matching clusters. |
| `yearlyLanguageDrift(sim)` | function | Yearly: isolated dialects drift apart — the source of *new* languages. |
| `vocabularySimilarity(a, b)` | function | How much two vocabularies agree (0..1).               |
| `freshVocabulary` / `inheritVocabulary` | functions | Starting / inherited symbol sets for newborns.        |

---

### 4.5.15 `weather.ts` + `climate.ts` — the environment (Phase 6)

**Why they exist:** survival depends on the land, and the land has moods.
Weather is *daily and local* (per `weatherRegionSize` region); climate is the
*same region's* slow baseline that drifts each year.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `seasonOf` / `seasonalTemperature` / `seasonalRainfall` | functions | The yearly cycle — pure math, no rng. |
| `updateWeather(sim)`    | function  | Daily: each region's weather comes from its climate plus the season plus daily noise. |
| `updateClimate(sim)`    | function  | Yearly: each region's climate random-walks within `climateVariability`. |
| `climateAt` / `climateDesirability` / `climateRegrowMultiplier` / `climateDiseaseMultiplier` | functions | How a region's climate affects life: desirable climates grow food faster, bad climates spread disease further. |
| `weatherFor(type)`      | function  | The multiplier table (rain grows food, storm costs travel, heat dries the ground). |

---

### 4.5.16 `disease.ts` — illness that spreads (Phase 6)

**Why it exists:** a crowded settlement should be more dangerous than an
isolated family — not from scripted plague events, but because density
multiplies transmission.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `DiseaseDef` interface  | type      | `infectivity`, `severity`, `incubation`, `duration`, `mortality`, `immunityChance`. |
| `createDiseases(count, rng)` | function | The world's disease catalogue, varied from the seed.   |
| `updateDiseases(sim)`   | function  | Daily: recover old infections, **introduce diseases with no carrier**, transmit through contact, detect outbreaks. |
| `introduceDiseases(sim)` | function | The natural entry point: a disease with no living carrier enters a settlement, weighted toward dense regions. Without this a world could never *catch* anything. |
| `transmitDiseases(sim)` | function  | Infected people infect nearby susceptible people; the chance is multiplied by local density and by close family contact. |
| `detectOutbreaks(sim)`  | function  | A region with ≥ 5 ill people is an outbreak — recorded once per region/disease per simulation and chained to its cause. |

---

### 4.5.17 `disasters.ts` — nature pushes back (Phase 6)

**Why it exists:** even a well-fed settlement must respect the land.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `updateDisasters(sim)`  | function  | Daily: with `disasterChancePerDay`, a random region is struck (flood/drought/wildfire/storm/earthquake); each disaster hurts people in its radius, damages food, and ends after its duration. |
| `activeDisasterCounts(sim)` | function | Current disasters per type, for the observer.         |
| `sim.activeDisasterEventId` | field   | The latest disaster event id, so a food shortage can be chained back to the disaster that caused it. |

---

### 4.5.18 `civilization.ts` — civilisation *recognition* (Phase 7)

**Why it exists:** the deepest outcome must never be scripted ("population >
N → civilization"). A civilization is *recognised* when enough strands of a
lasting society align in one region for a long time: a shared language, a
shared culture, political organisation, settlements, knowledge, and
infrastructure. Each region is scored daily and a score of 4+ strands over a
persistent population cluster becomes a civilization. It can
fragment (a distant branch with its own culture splits into a new
civilization) and it **collapses when it has no living members left** —
recognition is never permanent.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `civilizationDailyPhase(sim)` | function | Daily: prune dissolved members, re-centre, recognise new civilizations from region signatures, recompute population/centre/expansion milestones, fragment distant branches, and collapse dead ones. |
| `civilizationSignature(...)` (internal) | function | Counts strands (groups, settlements, cultures, languages, polities, agents, knowledge, infrastructure) per region — the raw evidence recognition uses. |
| `civilizationName(rng, cultureName)` | function | Emergent naming from a random part + the local culture's name. |

---

### 4.5.19 `political.ts` — polities and their treasury (Phase 7)

**Why it exists:** government should be *earned*, not granted. A polity is a
cluster of groups and settlements that keeps enough people together for
`polityRecognitionDays`; it has a leader (the most influential person), a
cohesion that rises and falls, an administration value, laws, borders, and a
real treasury it can tax and spend.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `polityDailyPhase(sim)` | function  | Daily: prune collapsed members, detect new polities, update cohesion/administration/leader, collect taxes, and dissolve polities that collapse. |
| `treasuryTake(sim, polity, resource, amount)` | function | Removes from a polity's treasury with capacity clamping (returns what was actually taken). |
| `treasuryTotal(polity)`  | function  | Food + wood + stone + money across the treasury.       |

---

### 4.5.20 `war.ts` — organised war between polities (Phase 7)

**Why it exists:** serious, lasting conflicts deserve serious mechanics.
War is not a scripted event: an escalated conflict between two polities
`warEnabled` organises into a war with a name, a stated cause, sides,
territorial stakes and a body count that is tallied daily. Wars run until
one side collapses or they make peace.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `warDailyPhase(sim)`    | function  | Daily: escalate qualifying conflicts into wars, apply casualty rates, resolve wars when a side collapses, and record territorial change + outcomes. |
| `warName(rng, a, b)`    | function  | Emergent names from the two sides.                      |

---

### 4.5.21 `infrastructure.ts` — building + city classification (Phase 7)

**Why it exists:** roads, granaries and wells make a place *liveable*.
Infrastructure is built by settlements and polities that have the means
(resources + people) at `infrastructureBuildChancePerDay`; roads and bridges
lower travel cost, wells raise food capacity nearby, storage preserves food,
irrigation boosts regrowth. `classifyCities` labels settlements
village/town/city/major city from real population + infrastructure scale.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `infrastructureDailyPhase(sim)` | function | Daily: build new pieces where affordable, dissolve abandoned ones, apply effects. |
| `classifyCities(sim)`   | function  | Daily: derive the city class of every settlement from real scale. |
| `infrastructureCode(type)` (in observe) | function | Numeric code per type, driving the client overlay.      |

---

### 4.5.22 `culture.ts` — culture, beliefs, class, inheritance, dynasties (Phase 8)

**Why it exists:** people who live together *become* alike. A culture is
detected from a cluster of people with similar behaviour and is transmitted
to children and trusted neighbours; it can diverge into new cultures. Belief
systems emerge from a culture plus knowledge and carry a **real cost** (an
institution consuming food daily) with real effects (charity, cohesion).
Social class is a *derived label* reclassified daily from real wealth,
property, education and influence. Property and wealth pass to children on
death (inheritance), and families whose wealth endures become dynasties.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `cultureDailyPhase(sim)` | function | Daily: detect new cultures, transmit to children/neighbours, diverge distant branches, run belief institutions. |
| `beliefDailyPhase(sim)` | function  | Daily: form beliefs (per `beliefFormationChancePerDay`), collect their institution cost, and apply effects (charity to needy members). |
| `classOf(agent)`        | function  | The derived class label (underclass/worker/middle/elite) from real numbers. |
| `updateClasses(sim)`    | function  | Daily: reclassify everyone; log class changes.         |
| `inheritanceDailyPhase(sim)` | function | On death: `inheritanceShare` of wealth/property passes to living children; families above the wealth bar become dynasties. |

---

### 4.5.23 `education.ts` — teaching, schools, law, crime (Phase 8)

**Why it exists:** what people know depends on who teaches them. Education
rises through apprenticeship and teaching; schools are founded by
settlements/polities with means and teachers. Law emerges in polities and
groups (with `lawDevelopmentChancePerDay`), and crime emerges from need,
opportunity and inequality — never from a scripted villain.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `educationDailyPhase(sim)` | function | Daily: teach the young, run schools, grow skills.      |
| `schoolsDailyPhase(sim)` | function | Daily: found schools where affordable, dissolve abandoned ones, enrol pupils. |
| `lawDailyPhase(sim)`    | function  | Daily: polities adopt laws; laws have real effects (e.g. theft penalties). |
| `crimeDailyPhase(sim)`  | function  | Daily: desperate people may commit crimes; victims and witnesses react. |

---

### 4.5.24 `economy.ts` — markets, money, banking, taxes, industry (Phase 9)

**Why it exists:** exchange only becomes an *economy* when it has prices,
value, and institutions. Markets track supply, demand and prices per region
(`marketEnabled`); a currency emerges **only after enough real exchange**
happened in a region (`currencyEmergenceTrades`) — money is never assumed.
Banking lets the wealthy save, lend and earn interest (`loanInterestPerYear`);
loans can default. Polities tax their population (`taxationEnabled`,
`taxRatePerYear`) and spend the treasury on public goods
(`publicSpendingEnabled`). Industry processes raw resources into goods along
chains.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `economyDailyPhase(sim)` | function | Daily: update markets from supply/demand, run market exchange. |
| `moneyDailyPhase(sim)`  | function  | Daily: mint currencies in regions that earned them, drift stability. |
| `bankingDailyPhase(sim)` | function | Daily: interest accrues, loans are repaid or default, savings are stored. |
| `taxationDailyPhase(sim)` / `publicSpendingPhase(sim)` | functions | Daily: collect taxes into polity treasuries; spend on roads/wells/storage that benefit the population. |
| `industryDailyPhase(sim)` | function | Daily: convert raw resources into processed goods along documented chains. |

---

### 4.5.25 `science.ts` — science (Phase 9)

**Why it exists:** science is not knowledge (knowing a concept) and not
technology (a practical invention) — it is *structured investigation*.
Only educated, resourced people (`scienceDiscoveryChancePerDay`) advance
science, and scientific findings unlock the advanced technologies
(writing, cartography, engineering, printing, machinery).

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `scienceDailyPhase(sim)` | function | Daily: investigators discover findings, findings propagate, and requirements for advanced technologies are unlocked. |

---

### 4.5.26 `history.ts` — deep history, archives, comparisons (Phase 10)

**Why it exists:** a world that never remembers is just a clock. History is a
structured, chainable record of everything meaningful (civilizations,
polities, wars, culture, science, infrastructure, figures). `recordHistory`
appends an entry; `eventChain` walks cause-and-effect; `historyDailyPhase`
records figures (influential/ruler/scientist people worth remembering),
yearly world snapshots (for "time travel"), and a yearly timeline. 
`worldAnalytics` gives per-year series, `compareWorlds` gives an honest
side-by-side of two worlds, and `archiveWorld` produces a reproducible,
serialisable archive of a world.

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `recordHistory(sim, type, targetId, message)` | function | Append a history entry (typed, with target id).        |
| `historyDailyPhase(sim)` | function | Daily: write the current year's timeline, record figures, take yearly snapshots. |
| `eventChain(sim, eventId)` | function | The cause-and-effect chain starting from an event id.   |
| `worldAnalytics(sim)`   | function  | Per-year series (population, births, groups, polities, civilizations, wars, knowledge, science, cultures, currencies). |
| `compareWorlds(a, b)`   | function  | Side-by-side facts of two worlds — no single "best".    |
| `archiveWorld(sim)`     | function  | A reproducible archive: seed, config, stats, civilizations, wars, timeline, events. |

---

### 4.6 `simulation.ts` — the loop

**Why it exists:** to make the fundamental loop explicit and to own time,
the population, and the event log.

| Symbol                  | Kind       | Purpose / use case                                              |
| ----------------------- | ---------- | --------------------------------------------------------------- |
| `Simulation` class      | class      | Owns config, rng, world, agents, time, events, and the daily log. |
| `constructor(config?)`  | function   | Builds the world (terrain, food, resource nodes) and spawns all 100 people, all from the seed. |
| `day` / `year` (getters)| getters    | Derive the current date from `totalTicks`.                     |
| `hour` (getter)         | getter     | The tick within the current day (drives the viewer clock).     |
| `log(message)`          | method     | Appends an event with a day prefix; caps the log to bound memory. |
| `logEvent(type, message, a, b)` | method | Records a **structured** `EventRecord` for observers *and* writes the same line to the text log. |
| `tick()`                | method     | **The loop.** For every alive agent: `act` → count meals → `rules.tick` → log deaths (as events) and notify the family. Emits `resource_discovered` when someone starts a new node. Then end the day when appropriate. |
| `advance(ticks)`        | method     | Runs a whole number of ticks — the one entry point the viewer/server pacing loop uses. |
| `endDay()` (private)    | method     | Resets the day counter, runs the social phase (society), regrows food **and resources**, runs migration, trade, aggregated gather events, and settlement detection, records a `DayRow` summary, resets daily counters. |
| `applyRuntimeConfig(overrides)` | method | Applies only `RUNTIME_CONFIG_KEYS` to the running config; returns `{applied, rejected}`. This is the **only** way the UI may change a running world. |
| `createChild(mother, father)` | method | Birth: new id, age 0, inherited traits, and the full web of parent/child/sibling references and relationships; both parents and the baby get memories. Emits a `birth` event. |
| `notifyDeath(dead)`     | method     | Living parents, children, and partner of the dead person each receive a high-importance "death" memory. The dead stay in the population forever (ancestry data). |
| `run(days)`             | method     | Runs whole days at once. `run(365)` = one year.                |
| `latestSummary()`       | method     | One-line summary of the last completed day.                    |
| Phase 3 fields          | fields     | `tradeCount`, `tradesToday`, `resourcesTraded`, `tradingPairs`, `migrationsTotal`, `migrationsToday`, `settlements`, `settlementTrack`, `settlementFormations`, `settlementDissolutions`. |

`EventRecord` is the machine-readable version of the event log:
`{id, tick, day, type, message, agentId?, agentId2?}` with a monotonic `id`
used as a read cursor. Observers poll events *after* an id, so a reconnected
viewer never misses or duplicates a birth/death/partnership/sickness/
migration/trade/settlement.

**Why `createChild` and `notifyDeath`?** Birth and death are the moments
the social fabric changes most. Rather than scattering relationship/memory
setup across the code, each moment lives in one method with its full
consequence. `createChild` is also public so tests can birth children
directly.

**Why aggregate `resource_gathered` per day?** Emitting a gather event per
tick would flood the event feed (thousands a day). The simulation counts
each person's gathered amounts and emits one event per person per resource
at day's end. `resource_depleted` is emitted once per node the first time
it runs out; `resource_discovered` once per person per node.

---

### 4.7 `stats.ts` — observation

**Why it exists:** we need to see what the simulation is doing without
watching 24,000 ticks a year. Stats are pure functions — they never mutate
state.

| Symbol                     | Kind       | Purpose / use case                                              |
| -------------------------- | ---------- | --------------------------------------------------------------- |
| `DayRow` interface         | type       | One day's summary row (the unit of the daily log), now including births, children/adults/elders, partners, generations, family size, average children, average relationship strength, **and Phase 3: wood, stone, trades today, migrations today, active settlements**. |
| `computeStats(...)`        | function   | Averages over **living** people, counts dead/sick/food, and summarizes the family structure (births today, adults/elders, partnered people, family sizes, generations) plus the Phase 3 daily totals passed in by the simulation. |
| `formatDayRow(row)`        | function   | One compact line per day for the terminal.                      |
| `inspectAgent(...)`        | function   | Human-readable dump of a single person: sex, stage, generation, parents/grandparents, partner, children, traits, relationships, last 5 memories, **inventory, migration target**. |
| `describeStatus(...)` (private) | function | Labels what a person is doing ("Searching for food", "Resting", "Gathering", "Travelling") from state only, without consuming randomness. |

**Why average over living only?** When people die, the averages stay
meaningful instead of being dragged to zero by corpses.

---

### 4.8 `view.ts` — visualization

**Why it exists:** a glanceable picture of the world. Deliberately ugly —
the goal is understanding, not beauty.

| Symbol           | Kind       | Purpose / use case                                        |
| ---------------- | ---------- | --------------------------------------------------------- |
| `render(world, agents)` | function | Pure function returning a string map. Person overlays food and water on their cell. |
| `legend()`       | function   | Explains the symbols.                                     |

```
~ water | . land | f food | o person | x dead
```

---

### 4.9 `main.ts` — the CLI

**Why it exists:** run experiments from the terminal. Argument parsing is
two tiny helpers (`has`, `numArg`, plus `boolArg` for the 0/1 on-off
switches) instead of a library — fewer dependencies, and the parsing is
fully visible.

| Symbol      | Kind      | Purpose / use case                                      |
| ----------- | --------- | ------------------------------------------------------- |
| `has`       | function  | Did the user pass `--flag`? (for booleans like `--quiet`) |
| `numArg`    | function  | Read `--flag N` as a number, or `undefined`.            |
| `boolArg`   | function  | Read `--flag 0|1` for the Phase 3 switches (`--gathering-enabled`, `--trade-enabled`, `--migration-enabled`). |
| main body   | script    | Parse args → build config → run days → print summaries (now incl. wood/stone, trades, migrations, settlements), maps, inspections, events. |

### 4.10 `tests/` — proof, not belief

`node --test "tests/*.test.ts"` runs **214 tests across sixteen files**.
They prove the rules work without watching the screen:

| File                     | Covers                                                      |
| ------------------------ | ----------------------------------------------------------- |
| `world.test.ts`          | Boundaries, land/water, exact food count, eating, regrowth  |
| `agent.test.ts`          | Food-seeking, eating-in-place, resting, wandering, never leaving land |
| `rules.test.ts`          | Hunger, energy, health damage, sickness, recovery, aging, all three death causes, health regeneration (agents use `zeroTraits()` so exact rates hold) |
| `simulation.test.ts`     | Time, days, years, starvation dynamics, event logging, population stats, **seeded determinism**, visualizer |
| `family.test.ts`         | Birth, parent/child/sibling references, family surviving death, life stages, multi-generation ancestry, **identical seeds → identical families** |
| `society.test.ts`        | Relationship create/adjust/decay, interactions + memories, partner threshold, reproduction, blocking by low health and by family |
| `traits.test.ts`         | Trait ranges, inheritance (average, deterministic, clamped), trait effects on hunger/movement/health |
| `memory.test.ts`         | Memory timestamps, capacity, lowest-importance-first pruning, meaningful-memory persistence |
| `observe.test.ts`        | Snapshot encoding (compact `[x,y,flags]`), flags round-trip, food-change drain, metrics, agent detail, results/death causes, timeline downsampling, **observing never disturbs determinism** |
| `conditions.test.ts`     | AND/OR specs, every comparison operator, empty-spec semantics, presets, UI metric list |
| `validation.test.ts`     | Default config valid, out-of-range/negative/unknown keys, reproduction-age ordering, runtime-only override keys, normalized config round-trips into a working simulation |
| `experiment.test.ts`     | Lifecycle (paused → running → completed), step vs advance, restart purity + **restart determinism**, run-until auto-complete and auto-pause, per-key runtime overrides, event cursors, food sequence |
| `api.test.ts`            | Full HTTP integration: server boot + static UI, schema, create/reject, lifecycle endpoints, snapshot polling with event/food/**resource** cursors, terrain with resource nodes, **the UI cannot create simulation state** (404 on injection routes, 400 on immutable overrides), restart determinism, run-until completion, 404s |
| `phase3.test.ts`         | Resource spawning/gathering/regrowth/depletion, inventory capacity, harvesting, eat-from-inventory, migration (disabled/deciding/children/already-travelling/walking), trade (mutual benefit, disabled, no surplus, relationship growth, once per day), settlement detection/dissolution, and that observers report all of it |
| `phase46.test.ts`        | Phase 4-6: trust/skills, group formation + pooling, governance (influence/leader/decision thresholds), territory expansion, conflict escalation/resolution + disabled clearing, diplomacy/alliances, knowledge discovery/technology/loss, language divergence/exchange, seasons/weather/climate, disease spread + **natural introduction**, disasters, snapshot/inspector/results integration, a bounded **emergent world** (groups, languages, knowledge, outbreaks, disasters all appear), and full-world **determinism** |
| `phase710.test.ts`       | Phase 7-10: civilization recognition/collapse/insufficient strands, polity recognition, war formation, infrastructure building + city classification, culture formation/transmission/disabled guard, beliefs, class, inheritance, schools, law, crime, currency emergence, markets, loans, taxation/public spending, industry, science discovery + advanced tech unlocking, history/figures/snapshots, event chains, world analytics, world comparison, world archives, **determinism**, **3-seed divergence**, a bounded **emergent world** (cultures, beliefs, settlements, figures all appear), and the **observer reads (experiment read methods + comparison)** |

---

### 4.11 `observe.ts` — the observer boundary

**Why it exists:** the viewer must read the world without ever influencing
it. This module is the only way the UI sees simulation state. Everything in
it is a **pure read** — it consumes no randomness, so watching a run can
never change its outcome (proven by test).

| Symbol                   | Kind       | Purpose / use case                                              |
| ------------------------ | ---------- | --------------------------------------------------------------- |
| `AGENT_STATE`            | constant   | Numeric codes for what a person is doing (wander/seek/eat/rest/follow/family/**gather/travel/trade**). States now live in 4 bits of the flags word. |
| `agentStateCode(agent, world, config)` | function | The visual state, derived purely from state (mirrors `decideMove` without consuming randomness). |
| `agentRecord(agent, …)`  | function   | Packs a person into `[x, y, flags]`. Flags are a bitfield: alive/sick/resting/child/partner/female + the 4-bit state code + **diseased (bit 10)**. |
| `buildSnapshot(sim)`     | function   | One compact frame: tick/day/year/hour, live stats, a flat agent array (index = agent id), the drained food **and resource** changes, the active settlements, **and the overlay layers (groups, conflicts, weather, disasters, drought, polities, civilizations, wars, infrastructure, cultures)**. |
| `liveStats(sim)` / `metrics(sim)` | functions | Live aggregates; now including wood, stone, trades, migrations, migrating people, settlements, **groups, people in groups, conflicts, languages, knowledge, technologies, specialists, infected, disasters, polities, civilizations, wars, infrastructure, cultures, beliefs, dynasties, currencies, science findings, figures** — the metric bag the run-until conditions and debug overlay use. |
| `agentDetail(sim, id)`   | function   | Full detail for the inspector: family, partner, children, traits, relationships, recent memories, **inventory, region, migration target, trade partners, group + trust, skills + knowledge + technologies + languages, disease + immunities, polity, civilization, culture, belief, social class, wealth, property, education, savings, debt, science findings, dynasty**. |
| `deathCauses(sim)`       | function   | Deaths split by cause (from the structured events), **now including disease and conflict**. |
| `experimentResult(sim, initialPop)` | function | The end-of-run summary: duration, births, deaths, generations, avg lifespan (mean age of the dead), families, food left, **trades, migrations, settlement formations/dissolutions, wood/stone remaining, groups formed/dissolved, conflicts, languages, knowledge, technologies, outbreaks, disasters, civilizations, polities, wars, cultures, beliefs, currencies, dynasties, figures, science findings, history entries, snapshots**, dominant death cause. |
| `timelineSeries(sim, maxPoints)` | function | Downsampled day log for the results chart (now including wood/stone/trades **and groups/knowledge/infected/civilizations/polities/wars/cultures/currencies** series). |

**Why the flat `[x, y, flags]` encoding?** Agents have sequential ids, so
agent *id* equals *array index*. One snapshot is just three numbers per
person — tiny enough to send at ~10–60 Hz even for 1000 people.

### 4.12 `conditions.ts` — "run until"

**Why it exists:** experiments need a way to stop themselves. Conditions are
plain data (`{metric, op, value}`) combined with AND/OR — no query language
to parse, and evaluation is a pure function over the metric bag.

| Symbol                      | Kind      | Purpose / use case                                      |
| --------------------------- | --------- | ------------------------------------------------------- |
| `CONDITION_METRICS`         | constant  | The metrics a user may stop on, labelled for the UI.    |
| `presetConditions(kind)`    | function  | "All dead", "Population below 10", "Year 100" presets.  |
| `isEmpty(spec)`             | function  | Empty specs never auto-stop (the UI default).           |
| `evaluateConditions(spec, metrics)` | function | Pure evaluation; used by the experiment after every advance. |

### 4.13 `config-schema.ts` + `validation.ts` — data-driven forms, last-line defence

**Why they exist:** the Lab form must not be a hardcoded list in the UI
(schema), and the server must never trust the UI (validation).

| Symbol                  | Kind      | Purpose / use case                                      |
| ----------------------- | --------- | ------------------------------------------------------- |
| `SchemaField` / `ConfigSchema` | types | Field metadata: bounds, step, default, **scale** (fractions shown as %), **type `"number" | "percent" | "select"` with `options`** (e.g. `governanceModel`), whether it is runtime-changeable. |
| `CONFIG_SCHEMA`         | constant  | Every tunable engine key in labelled groups (**now including groups, cooperation, territory, conflict, governance, knowledge, language, economy, weather, disease, disasters, climate**). The UI renders this; the schema is served over HTTP. |
| `toConfigValue` / `toClientValue` | functions | Convert between client units (%/raw) and engine units; select values pass through unchanged. |
| `validateConfig(config)` | function | Type + bounds + internal consistency (e.g. reproduction age between adult and elder age; old age start at least adult age; select values must be one of the options). |
| `validateRuntimeOverrides(overrides)` | function | Only `RUNTIME_CONFIG_KEYS`, with bounds. |
| `normalizeConfig(raw)`  | function  | Starts from the engine defaults (so every engine key is present) and applies submitted schema values. |

### 4.14 `experiment.ts` — the lab model

**Why it exists:** a named simulation plus its lifecycle, buffered observer
state, and run-until handling. The server paces it; the UI drives it; the
engine stays untouched inside.

| Symbol                    | Kind      | Purpose / use case                                      |
| ------------------------- | --------- | ------------------------------------------------------- |
| `Experiment` class        | class     | Owns the base config, the live `Simulation`, status, speed, run-until, snapshot ring and food log. |
| `status` / `start/pause/stop/restart` | | Lifecycle. `restart` rebuilds from a **copy** of the base config, so live overrides never contaminate future restarts. |
| `step(ticks)` / `advance(ticks)` | methods | Step works while paused; advance only while running (called by the server pump). |
| `applyOverrides(raw)`     | method    | Validates per key, applies the valid ones to the engine, reports applied/rejected. |
| `latest` / `eventsSince(afterId)` / `foodSince(seq)` / `resourceSince(seq)` | | Cursor-based reads: the latest snapshot, structured events after an id, food changes after a sequence number, and resource changes after a sequence number. |
| `results()` / `timeline()` | methods | End-of-run summary + downsampled series. |
| Phase 7-10 reads          | methods   | `civilizations()`, `polities()`, `wars()`, `cultures()`, `beliefs()`, `currencies()`, `schools()`, `dynasties()`, `figures()`, `historyTimeline()`, `snapshots()`, `analytics()`, `archive()`, `eventChain(id)`, `compareWith(other)` — all pure reads that never advance the world. |
| `ExperimentRegistry`      | class     | In-memory store of experiments (one per server process). |

**Why copies of the base config everywhere?** `applyRuntimeConfig` mutates
the simulation's own config object. If that object *were* the base config,
a live tuning session would silently change the definition of the experiment
and break restart-reproducibility. Passing `{...config}` to each new
`Simulation` keeps the base immutable.

### 4.15 `server.ts` — the HTTP boundary

**Why it exists:** a zero-dependency web server (`node:http`) that serves
the static UI and a small REST API, and paces running experiments.

| Aspect                    | Purpose / use case                                      |
| ------------------------- | ------------------------------------------------------- |
| Static serving            | Serves the built React client (`client/dist/`) when present, otherwise the V1 `public/` viewer — both with path-traversal protection. `public/` remains fully working as the fallback, so the old lab is never lost. |
| REST API                  | `/api/config-schema`, `/api/experiments` CRUD, lifecycle (`start/pause/stop/restart/step/speed/config/run-until`), reads (`snapshot/agent/results/metrics/config/world`), **and Phase 7-10 reads (`civilizations/polities/wars/cultures/beliefs/currencies/schools/dynasties/figures/history/snapshots/analytics/archive/event-chain/:eventId/compare/:otherId`)**. |
| Pacing loop               | `setInterval(100ms)` advances each running experiment by its speed (1× = 10 ticks/s). |
| Authoritative-by-construction | There is no route that can inject agents, food or events. Every endpoint either runs the engine or reads its state. |

### 4.16 `public/` — the V1 observer client (fallback)

**Why it exists:** the original arcade-style viewer + lab form. Plain
HTML/CSS/JS plus Canvas 2D — no framework, no build step, nothing the
engine depends on. It is still served whenever the React client has not
been built (no `client/dist`), so a fresh checkout works out of the box.

| Screen     | What it does                                                  |
| ---------- | ------------------------------------------------------------- |
| Lab        | Lists experiments + local history (localStorage); schema-driven create form (**with select fields for choices like `governanceModel`**) with presets (**including Civilized/Mercantile/Scientific era**) , seed + randomize, run-until presets. |
| World      | Canvas: terrain + food + **resource** layers (offscreen canvases, incremental food/resource updates), agents coloured by state (including gather/travel/trade/**diseased ring**), **settlement markers**, **migration line for the selected agent**, **overlay toggles for food/resources/groups/conflicts/weather/disasters/drought/polities/civilizations/wars/infrastructure/cultures**, camera pan/zoom/follow, agent inspector (with inventory/region/trade partners/**group+trust, skills+knowledge+languages, health+disease, polity+civilization+culture+belief+class, wealth+finance, science**), live stats (**incl. groups, conflicts, languages, knowledge, infected, disasters, polities, civilizations, wars, cultures, beliefs, currencies, infrastructure, dynasties, science, figures**), event feed, play/pause/step/restart/speed, run-until status, live-tuning modal, debug overlay, floating birth/death/heart/migration/trade effects. |
| Results    | Summary cards (**incl. groups, conflicts, outbreaks, disasters, food left, civilizations, polities, wars, cultures, beliefs, currencies, dynasties, science findings, figures, history, snapshots**), death-cause breakdown (**incl. disease + conflict**), canvas timeline chart (population, food, wood, stone, **groups, knowledge, infected, civilizations, polities, wars, cultures, currencies**); saved to local history. |

**The client never decides outcomes.** It sends observer commands
(`POST /api/experiments/:id/start|pause|step|speed|config`) and renders
whatever the server reports. Interpolation happens between the last two
snapshots at 60 fps while the server runs at 10 ticks/s per speed step.

### 4.17 `client/` — the world explorer (React + Vite + Three.js)

**Why it exists:** a production-grade, Google-Maps-style observer for the
same engine. The world fills the viewport, chrome floats over it, and every
visual is rendered on the GPU through a single Three.js scene — React never
renders per-entity components, so a world of thousands of people stays smooth.

The client is a **separate npm subproject** (`client/package.json`) that
builds to `client/dist`, which `server.ts` serves in preference to
`public/`. In development it runs under Vite with `/api` proxied to the
server (`client/vite.config.ts`).

| Area                   | What it does                                                  |
| ---------------------- | ------------------------------------------------------------- |
| `src/lib/`             | Typed mirror of the server payloads (`types.ts`), the REST client (`api.ts`), the spatial indexes (`spatial.ts`), palettes/labels (`colors.ts`), formatting (`format.ts`) and the experiment presets (`presets.ts`). |
| `src/hooks/`           | `useSnapshotPoll` streams snapshots on a 250 ms cursor — events/food/resources after an id/seq, never full replays. `useQueries` wraps every server read in TanStack Query. |
| `src/state/uiStore.ts` | Zustand store for **pure UI state only** (selection, layers, panels, follow, camera intent, speed). No simulation data lives here. |
| `src/world/`           | The Three.js renderer (`WorldRenderer3D.ts`): an aerial `PerspectiveCamera` with orbit/pan/zoom-to-cursor/damping, a heightfield terrain mesh (per-vertex biome colours), translucent depth-shaded water, terrain-following river/road ribbons, `InstancedMesh` forests + food-field patches + stone boulders + low-poly settlement clusters + agent figures (state-tinted, snapshot-interpolated), instanced overlay rings for groups/conflicts/polities/civilizations/wars/cultures/weather/disasters/drought, day/night lighting, Raycaster picking, LOD (people/trees/fields gate by camera distance) and a render loop that never touches React. `geo.ts` is a renderer-agnostic adapter deriving the visual geography (elevation, biomes, rivers, forests, height sampling) from the real `water[]`/`food[]`/`resources[]`; `coordinateTransform.ts` is the single authoritative sim↔world coordinate mapping (sim x → world X, sim y → world Z, elevation → world Y) used by every visual layer. |

| `src/world/` — V1.5 living-planet upgrades | **Seamless toroidal world**: the sim grid stays a hard rectangle, but the visuals tile it seamlessly — terrain/water extend past the grid by `wrapMargin(geo)`, terrain/water sampling is periodic (`wrapContinuous`/`wrapCellIndex` in `coordinateTransform.ts`), edge-near content is instanced at its wrapped copies (`tilePlacements`, ≤ 4 per instance), food vertex repaints wrap, and the camera target wraps when panning across a border (so no void is ever visible). **Tree variety**: three instanced archetypes (pine/broadleaf/round) blended by jitter, with per-cell density `d` (moisture/wood-driven) so humid valleys form dense clusters. **Settlement richness**: each settlement is a logical cluster — central market/government tower on a plaza, homes ringed around it, farm sheds on the fringe, and farmland plots whose size/brightness track the settlement's real food availability (food-poor towns visibly shrivel). **Living sky**: an instanced cloud-puff field (periodically wrapped, drifting, denser/darker under storms) plus a rain-streak field under weather cells and storm-tightened fog, all gated by the *weather* layer toggle. Geometry merging uses `mergeGeoms()` (normalises parts via `toNonIndexed()`) so mixed-index primitives like Icosahedron merge safely. **Always-legible twilight**: day/night lighting never goes near-black — `applyTimeOfDay` caps the darkness at a visible moonlit level (`dark = 0.75 - max(0, day)*0.75`) with higher sun/hemi floors and brighter night sky/fog, so the world stays coloured at midnight (the sim starts at hour 0) instead of washing out. |
| `src/components/`      | Floating chrome: top bar, map controls (zoom/recenter/layers/follow), layers panel with legends, contextual entity inspector, search palette, events feed, world-systems catalogue (civilizations/polities/wars/cultures/beliefs/dynasties/currencies/figures), timeline chart (plain SVG, no charting lib), results modal, and the experiment-lab create screen. |

**Start-up food scaling:** the default `initialFood` (400) was tuned for the default population (100). `ExperimentRegistry.create` (experiment.ts) now scales starting food to the classic ~4 units per starter (`population * 4`) whenever the caller leaves it at the default value, so large worlds no longer starve out on day one; deliberately low budgets (e.g. the Harsh preset) are left untouched.

**Interaction model:** the world is always live. Click a dot to inspect a
person (`/agent/:id`), an overlay marker to inspect a structure, follow an
agent to keep the camera on them, search for anything, toggle layers, scrub
the timeline, and read the event feed as history unfolds. The client sends
the same observer commands as V1 and renders whatever the server reports —
it never decides outcomes.

---

## 5. How data flows through one tick

```
simulation.tick()
  │  totalTicks++, ticksInDay++
  │
  ├── for each agent (in id order, so the order is stable):
  │     agent.act(world, config, rng)
  │       ├── decideMove()      → reads hunger/energy/food/family/migration/gather
  │       ├── move (or stay)
  │       ├── discoverTarget()  → log "resource discovered" first time
  │       ├── gather()          → take from node into inventory (if in range)
  │       ├── harvest()         → store ground food (if below target)
  │       └── eat()             → stored food first, then ground food
  │     rules.tick(agent, config, rng)
  │       ├── age, hunger, energy, sickness, health damage, regen
  │       └── death check → sets alive = false, returns cause
  │     if died: log event, deathsToday++, notifyDeath(family)
  │
  └── if ticksInDay === ticksPerDay:
        endDay()
          ├── society.dailySocialPhase(sim)
          │     ├── interactions  → grow strengths, add memories
          │     ├── partnerships  → couples form above the threshold
          │     └── reproduction  → createChild for eligible couples
          ├── society.dailyTrade(sim)             → bilateral exchange
          ├── groups.updateGroups(sim)            → membership, detect, split, merge, cooperation
          ├── diplomacy.dailyDiplomacy(sim)       → group-to-group relations
          ├── territory.updateTerritory(sim)      → claim, expand, shrink
          ├── conflict.updateConflicts(sim)       → escalate, fight, resolve
          ├── language.languageDailyPhase(sim)    → clusters, exchange, spread
          ├── knowledge.knowledgeDailyPhase(sim)  → skills, discovery, teaching, technology
          ├── weather.updateWeather(sim)          → per-region weather from season + climate
          ├── disease.updateDiseases(sim)         → recover, introduce, transmit, outbreaks
          ├── disaster.updateDisasters(sim)       → strike, hurt, end
          ├── Phase 7: civilization/political/war/infrastructure phases
          │     ├── civilization.civilizationDailyPhase(sim)  → recognise, fragment, collapse
          │     ├── political.polityDailyPhase(sim)           → detect polities, cohesion, taxes
          │     ├── war.warDailyPhase(sim)                    → escalate conflicts into wars, resolve
          │     └── infrastructure.infrastructureDailyPhase(sim) → build, dissolve, apply; classifyCities
          ├── Phase 8: culture/education phases
          │     ├── culture.cultureDailyPhase(sim)   → detect, transmit, diverge, beliefs
          │     ├── culture.beliefDailyPhase(sim)    → belief institutions + effects
          │     ├── culture.updateClasses(sim)       → reclassify by real wealth/skill/influence
          │     ├── culture.inheritanceDailyPhase(sim) → wealth passes to children; dynasties
          │     └── education.educationDailyPhase(sim) → teaching, schools, law, crime
          ├── Phase 9: economy/science phases
          │     ├── economy.economyDailyPhase(sim)   → markets + exchange
          │     ├── economy.moneyDailyPhase(sim)     → mint currencies that were earned
          │     ├── economy.bankingDailyPhase(sim)   → savings, loans, defaults
          │     ├── economy.taxationDailyPhase(sim)  → taxes into treasuries
          │     ├── economy.publicSpendingPhase(sim) → spend treasury on public goods
          │     ├── economy.industryDailyPhase(sim)  → process raw resources into goods
          │     └── science.scienceDailyPhase(sim)   → investigations, findings, advanced tech
          ├── history.historyDailyPhase(sim)        → timeline, figures, yearly snapshots
          ├── yearly (day = year boundary):
          │     ├── climate.updateClimate(sim)    → slow regional climate drift
          │     ├── language.yearlyLanguageDrift(sim) → dialect divergence
          │     └── knowledge.checkKnowledgeAndTechLoss(sim) → lost knowledge disappears
          ├── world.regrowFood(config, rng)       → weather × climate × drought multipliers
          ├── world.regrowResources(config, rng)
          ├── migration.considerMigrations(sim)   → set migration targets
          ├── decayTrust for every agent          → trust fades daily
          ├── logDailyGatherEvents()              → aggregated + depletion events
          ├── settlements.updateSettlements(sim)  → detect / dissolve
          ├── detectFoodShortage()                → chains back to the disaster that caused it
          ├── push DayRow (births/deaths/meals + Phase 3-10 aggregates)
          └── reset daily counters
```

Determinism guarantee: agents are always processed in id order, all
randomness comes from one `rng`, migration and trade consume none of it,
Phase 7-10 randomness flows through the **separate `auxRng`**
(`seed*37 + day*7919`) so adding a new daily phase never perturbs the core
sequence, and nothing uses wall-clock time.

---

## 6. How to extend (Phase 4+)

The layout anticipates growth without building it now:

- **New body rule** → add a function in `rules.ts`, a config value in
  `config.ts`, a test in `tests/rules.test.ts`.
- **New decision** → add a branch in `agent.decideMove`.
- **New world feature** → new grid + method in `world.ts`.
- **New resource type** → add a type to `resource.ts`, a spawn rule, and
  a config amount + regen. The generic model does the rest.
- **New event type** → add a type to `EventType`, emit with `logEvent`,
  and render it in the client event feed.
- **New social rule** → a step in `society.dailySocialPhase` or its own
  module called from `endDay` (as migration, trade and settlements are).
- **New tunable** → add it to `config.ts` **and** either mark it
  runtime-changeable in `RUNTIME_CONFIG_KEYS` or leave it immutable, then
  describe it in `config-schema.ts`. The Lab form, validation and live
  tuning pick it up automatically.
- **New run-until metric** → expose it from the engine (`observe.metrics`)
  and list it in `CONDITION_METRICS`.
- **New society/economy rule (Phases 7-10)** → a new module (like
  `civilization.ts` or `economy.ts`) called from `endDay`, plus a master
  switch + tunables in `config.ts`/`config-schema.ts`, and a test in
  `tests/phase710.test.ts`.
- **New historical fact** → `recordHistory(...)` from the module that
  discovers it; it flows into the timeline, figures, snapshots and archive
  automatically.

---

## 7. The observation boundary (why the viewer is safe)

The whole Phase 2.5/2.6 stack rests on one rule:

> **The UI never mutates the world.** The engine is the only authority.

Every interaction crosses one of three channels:

1. **Reads** — snapshots, metrics, agent detail, results. Pure, no rng.
2. **Observer commands** — play/pause/step/restart/speed/run-until. These
   only tell the *server* to advance the engine; they cannot change rules.
3. **Runtime config** — the *engine* decides which keys may change mid-run
   (`RUNTIME_CONFIG_KEYS`). Anything else is rejected and requires a
   restart, so the world itself is never edited from outside.

Determinism is preserved because observation consumes no randomness, agent
processing stays in id order, and restart always rebuilds from an immutable
copy of the base config. `api.test.ts` proves the boundary: routes that
would inject agents/food/events simply do not exist (404), and immutable
overrides are refused (400).

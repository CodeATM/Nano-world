# Decisions

Every non-obvious choice made while building Phase 1, Phase 2 and the
Phase 2.5/2.6 viewer + experiment lab, and *why* it was made. Each
decision answers the project's standing question:

> **What new possibility does this create?**

---

## D1. TypeScript, run natively by Node, no build step

Node.js 24 executes `.ts` files directly (type stripping). We ship no
`tsc` build step and no bundler; the code you read is the code that runs.

- **Why:** zero ceremony, zero toolchain. `npm start` just runs
  `node main.ts`.
- **What it creates:** a project anyone can open and run instantly, which
  is exactly what we need to stay understandable.
- **Trade-off:** no runtime type checking (types are stripped). We get
  type safety from `npm run typecheck` at development time instead.
- **Rule followed:** erasable-only TypeScript — no enums, no decorators,
  no parameter properties — so Node can run the files directly.

## D2. Zero runtime dependencies

Only `typescript` + `@types/node` as dev tools (for typechecking only).
`node:test`, `node:assert`, `node:util` provide tests and CLI parsing.

- **Why:** every dependency is a maintenance liability and a mystery. For
  a simulation we must *understand* completely, stdlib is plenty.
- **What it creates:** a codebase with no hidden behavior.

## D3. One seeded PRNG (mulberry32), never `Math.random()`

- **Why:** reproducibility is the whole point of the project. Experiments
  must be comparable, which demands identical runs for identical seeds.
  mulberry32 is ~10 lines, deterministic across machines, and adequate for
  100 agents.
- **What it creates:** the ability to run the same experiment twice and
  trust the difference is caused by the changed variable, not by luck.
- **Rule:** the single `rng` is passed around as an argument; it is never
  global and never re-seeded mid-run.

## D4. Flat files, one concept per file

`config`, `rng`, `world`, `agent`, `rules`, `simulation`, `stats`, `view`,
`main`. No `src/` nesting, no barrels, no dependency-injection layer.

- **Why:** the fastest way to understand a system is to know which file
  owns which concept. Nine small files beat one large architecture.
- **What it creates:** a codebase a newcomer can fully read in an hour.
- **Guardrail:** when a file stops being about one thing, we split it —
  not before.

## D5. Rules as data (`config.ts`), not hardcoded constants

Every behavior value lives in one file with a comment. Logic never
contains magic numbers.

- **Why:** the spec demands experiments like "seed 12345, food 500" vs
  "seed 12345, food 200". That is only possible if every value is a knob.
- **What it creates:** a scientific instrument instead of a program.
- **Detail:** `makeConfig` ignores `undefined` overrides — a real bug we
  hit when the CLI passed `seed: undefined` and wiped the defaults.

## D6. Time is independent from real time; tick = 1 hour

- **Why:** we must run 10 years without waiting 10 years. Nothing in the
  simulation touches wall-clock time.
- **What it creates:** the ability to run 1 day or 1000 years with the
  same code.
- **Detail:** rules are written *per day* and divided by `ticksPerDay` in
  code, so "hunger rises 12/day" reads naturally and time scale can change
  without touching logic.

## D7. People have limited perception (`viewRadius`), not world knowledge

- **Why:** if people could see all food, they would never starve unless
  the world were truly empty — boring. Real uncertainty creates real
  problems: *where is food?* *is it reachable?*
- **What it creates:** the exact phenomenon we want — hunger drives
  movement because food is somewhere the person cannot see.
- **This is the rule-driven replacement** for a scripted "go find food"
  story.

## D8. Greedy movement, no pathfinding

- **Why:** pathfinding (A*/BFS) is a real system we don't need yet. A
  person takes one step per tick that reduces the distance, walking around
  water when possible and wandering when blocked.
- **What it creates:** believable food-seeking at negligible code cost.
  Upgrading to real pathfinding later is a local change in
  `agent.stepToward`.

## D9. Multiple people may share a cell

- **Why:** collision resolution (move "costs", blocking, stacking) is
  complexity that earns nothing in Phase 1.
- **What it creates:** no artificial population limit and simpler movement
  — people literally cluster where the food is, which is informative.

## D10. Water as random-walk blobs

- **Why:** we need obstacles but not a terrain generator. A few random-walk
  "lakes" produce connected, land-like geography deterministically.
- **What it creates:** food reachability varies by location — some people
  start near lakes, some in rich fields. Spatial luck becomes a thing.

## D11. Food regrows (and is configurable to zero)

- **Why:** a fixed pile of food guarantees extinction; that makes the world
  a death sentence, not a living world.
- **What it creates:** long-term survival as a *possibility*, which is
  Phase 1's question. `foodRegrowthPerDay: 0` keeps the pure-depletion
  experiment available.

## D12. Health regeneration — added because the first 10-year runs killed everyone

This is the most instructive decision. The first version had *no* health
recovery: health only went down. Experiments showed:

- With food abundant, people still all died within 1.7 years.
- 99/100 deaths were "health reached zero" — caused overwhelmingly by
  recurring sickness (and some exhaustion/hunger churn).
- **Diagnosis:** with no regeneration, every illness is a permanent wound.
  Infection is rare (1–2%/day) but recurring, and the wounds accumulate
  until death is mathematically inevitable. The world was a death sentence
  for everyone, no matter what they did.

**Fix:** health now regenerates 5/day while the body is coping (not
severely hungry, not exhausted, not sick). After re-tuning sickness down,
~21 of 100 survive 10 years, with deaths spread across the whole decade.

- **What it creates:** a reason to keep yourself fed and rested; a world
  where *choices matter* for survival instead of a slow guaranteed decline.
- **Lesson recorded:** any new rule must be checked for "does this make a
  path to survival impossible?" before shipping.

## D13. Death checks in a fixed order, `rules.tick` owns `alive`

- **Why:** determinism requires that equal conditions always produce the
  same cause of death; one owner of life/death is easier to test and trust.
- **What it creates:** testable, predictable death.

## D14. No reproduction in Phase 1

- **Why:** births are a major new system (new people, population dynamics,
  carrying capacity). The spec earns phases: Phase 1 proves the loop works,
  Phase 2+ adds families and traits.
- **Consequence (accepted):** every long run ends in extinction. The
  *rate and shape* of that decline is the science Phase 1 is built to
  reveal. It also gives us a clean baseline to compare Phase 2 against
  when reproduction arrives.

## D15. Events are free-form strings with a day prefix

- **Why:** the spec asks for observable important events without a massive
  event system. A tagged, timestamped line is enough for debugging and
  future development, and trivially extensible.
- **What it creates:** the ability to grep the story of any person's life
  (`--events`), which is exactly what debugging needs.

## D16. Statistics average over living people only

- **Why:** corpse averages are misleading — when people die, health and
  hunger averages would plummet for reasons unrelated to the living.
- **What it creates:** a daily summary that stays legible through a
  population decline.

## D17. Visualization is a pure string function

- **Why:** a visualizer that mutates state would corrupt the simulation;
  a pure function can be called anywhere, any time, safely.
- **What it creates:** free inspection (`--visualize-every N`) with zero
  risk to determinism.
- **Anti-goal honored:** no GUI, no colors, no animation. Understanding,
  not beauty.

## D18. Tests are deterministic by construction

- **Why:** we want tests to prove rules, not randomness. Rate-based tests
  switch stochastic noise off (`sicknessProbabilityPerDay: 0`) so exact
  expectations hold; probability tests force the odds to 100% so behavior
  is guaranteed.
- **What it creates:** 34 tests that can never flake.

## D19. The CLI is 20 lines of manual parsing

- **Why:** a config parser library is overhead for ~10 flags. Two tiny
  helpers (`has`, `numArg`) are transparent and dependency-free.
- **What it creates:** full experimental control from the terminal
  (`--seed`, `--days`, `--initial-food`, `--food-regrowth`, ...).

---

# Phase 2 — Families, Traits, Memory, Relationships

Phase 2 was earned, not assumed. Phase 1 had to prove the loop (perceive →
decide → act → body → time) and the health/survival economy first. Only
then did we add people *who relate to each other*.

## D20. Reproduction is a daily social phase, not a per-tick body rule

- **Why:** births involve *two* people and the relationship between them —
  a different concern from "one body gets hungrier". Putting it in the
  per-tick loop would tangle social logic into the body rules and make the
  loop hard to follow. `society.dailySocialPhase` runs once per day, right
  next to food regrowth: interactions → partnerships → reproduction.
- **What it creates:** a clear "social day" that can be read, tested, and
  extended as a unit. It also means social costs are paid once a day, not
  24× a day.

## D21. Falling in love is earned: partnerships need relationship strength

- **Why:** if any two adults could instantly couple, everyone would pair
  on day one and "society" would be a formality. Requiring repeated
  contact (interactions grow strength; a threshold of 60 must be crossed)
  makes *who* you meet matter.
- **What it creates:** the rule-driven replacement for romance. Two people
  who live near each other and interact often fall in love; strangers do
  not. It also self-limits pairing in a sparse world.

## D22. Relationships are directed, and kinship decays slower than friendship

- **Why:** one person's fondness is not the other's. Directed
  relationships (`agent.relationships`) let unrequited feelings and
  asymmetric bonds exist for free. And families should not need upkeep —
  parents stay parents automatically (family decay 0.05/day) while
  friendship (0.2/day) needs renewing.
- **What it creates:** a world where kinship is structurally stable and
  friendship is effort — exactly the asymmetry we want.

## D23. Traits: five inherited multipliers, inheritance = average + mutation + clamp

- **Why:** "children resemble parents" is the requirement. Five simple
  multipliers plugged into the existing body-rate equations (rules.ts reads
  them through `agent.traits`) give inheritance a real effect with zero new
  systems. Mutation (20% chance, up to ±0.05) provides genetic drift;
  clamping to ±0.5 keeps rates sane.
- **What it creates:** lineages with character. A hardy family stays hardy
  unless a mutation helps or hurts; the fertility trait literally tunes a
  family's reproduction rate.

## D24. Memory is a bounded list ranked by importance

- **Why:** unbounded memory is unbounded memory (and unrealistic). A cap of
  50 with lowest-importance-first pruning means people *forget small talk
  but remember births and deaths*. A surviving "meaningful" memory
  (importance ≥ 50) halves relationship decay with that person — memory
  and relationship feed each other.
- **What it creates:** relationships that persist because the people
  *remember each other*, not just because the numbers say so.

## D25. `isFamily` means blood family — and this was a real bug

- **Why:** the first version defined family as parent/child/sibling/
  *partner*. That is correct for "who is my household" but wrong for
  reproduction: `reproduction` refused every real couple (partners are
  "family" to each other!), and the world had **zero births**.
- **Fix:** `isFamily` = parent/child/sibling (shared parent) only.
- **Lesson:** every "is X a Y" predicate must be checked against *which
  question it answers*. Household ≠ reproductive eligibility.

## D26. Children: rest before follow, and a starving child searches alone

Two bugs showed the child rules by their failures:

1. **Starving in place.** A child glued to a well-fed parent rests while
   its hunger rises to 100 → starvation. Fix: a child whose hunger is ≥ 70
   with no food in sight leaves the family to search.
2. **Chasing forever.** A child following a parent who keeps moving can
   never close the gap, so it never rests → energy 0 → health drain →
   "health reached zero". Fix: the exhaustion rule comes *before* the
   follow rule — an exhausted child stops to recover.

- **What it creates:** children that survive their dependence, forming the
  family clusters on the map instead of becoming corpses.
- **Diagnostic lesson:** when *everyone* of a kind dies, read the death
  causes before theorizing — we instrumented deaths by cause, year, and
  parent-status to find these.

## D27. Balance is found by running, not by guessing

Phase 2 shipped with a social knob-set that *felt* right and produced zero
births in 10 years. The interaction growth (+1..+4) was too small for the
decay (0.3/day) and the wandering that spread meetings across many
different people — strength never reached the 60 threshold. Tuning:

- `interactionGrowth` up to 5/10/15/20 and `interactionProbabilityPerDay`
  to 0.8, `relationshipDecayRate` to 0.2 → bonds can actually form.
- `foodRegrowthPerDay` 0.05 → 0.08 and `reproductionProbabilityPerDay`
  0.01 → 0.006 → smoothed the initial famine and the overshoot-and-crash
  (year 0–2 baby boom that starved the world).

- **Lesson:** a living world's numbers are discovered empirically. The
  experiments (`--days 3650`) and the year-by-year death/birth breakdown
  are the debugging tools for that.

## D28. `createChild` and `notifyDeath` are single moments of social consequence

- **Why:** birth and death are where the social fabric changes most. All
  the consequence (references, relationships, memories) lives in one method
  each, rather than being sprinkled through the loop. Both are public so
  tests can trigger them directly.
- **What it creates:** a single place to reason about "what happens when a
  baby is born" and "what happens when someone dies".

## D29. Dead people are never deleted — they become ancestry data

- **Why:** families need grandparents. Removing the dead would sever
  `parent` references and destroy the multi-generation story. Keeping them
  (marked `alive = false`) costs memory but preserves lineage and lets
  `--inspect` show a real family tree.

## D30. Determinism now covers the social world

- **Why:** the promise "same seed = same world" must survive Phase 2.
  Reproduction, partnership, and trait inheritance all draw from the one
  rng, agents are processed in id order, and the social phase iterates
  snapshots. A test runs the same config twice and asserts identical
  families (same population, same generations, same traits, identical
  daily log).
- **What it creates:** experiments like "higher mutation rate" are still
  clean — the only difference is the changed variable.

## D31. A spatial index keeps the social phase cheap

- **Why:** naive "who is near me" is O(n²) and would slow the world as
  families grow. A cell-based hash (`buildIndex`) makes "nearby" queries
  proportional to the number of nearby people, so a population in the
  hundreds runs quickly.
- **Anti-goal honored:** it's a plain hash map — no spatial tree, no
  over-engineering.

---

## D32. The engine stays authoritative; the UI only observes

Phase 2.5/2.6 adds a server and browser UI, but the simulation rules remain
exactly where they were. The viewer is a **pure observer**: it renders
snapshots and sends observer commands (`play/pause/step/restart/speed`).
There is no route that can inject agents, food, or events — the API test
asserts those routes return 404.

- **Why:** the project's value is the *engine*. A UI that could edit the
  world would make the simulation untrustworthy and the viewer impossible
  to reason about.
- **What it creates:** the world is guaranteed correct no matter how the
  UI is used; anyone can build a new frontend against the same honest API.

## D33. Zero-dependency server and UI (stdlib + Canvas 2D only)

`server.ts` is plain `node:http`; the client is plain HTML/CSS/JS on a
Canvas. No Express, no React, no bundler, no `npm start` that hides a build.

- **Why:** D2 forbids runtime dependencies, and that discipline must not
  quietly erode the moment a web UI appears.
- **What it creates:** the whole project (engine + server + viewer) still
  runs with `npm install && npm start` and zero hidden behavior.

## D34. Observation is a pure read that never consumes randomness

`observe.ts` derives everything (state codes, stats, results) from existing
state; it never calls `rng`. `world.drainFoodChanges()` is the one place
observing touches the world, and it only *reads out* a change list.

- **Why:** watching a simulation must not change its outcome — otherwise
  the "same seed reproduces the same world" promise breaks the moment a
  viewer is attached. A test runs a config twice, observes one run, and
  asserts the daily logs are identical.

## D35. Compact snapshot encoding (`[x, y, flags]`), not JSON objects

Agents have sequential ids, so snapshot agents are a flat array where
`id * 3` is the person's slot. Every flag that matters for drawing (alive,
sick, resting, child, partner, sex, 3-bit state code) is one bitfield.

- **Why:** a 1000-person world as JSON objects would be several megabytes
  per frame; the flat form is a few kilobytes. The viewer polls at ~10 Hz
  and interpolates at 60 fps.
- **What it creates:** watching large populations stays smooth without
  any server-side codegen or compression library.

## D36. Server-paced ticking; the client only interpolates

The server advances running experiments in a 100 ms pump (speed = ticks per
pump; 1× = 10 ticks/s). Clients poll snapshots (~66 ms), interpolate between
the last two, and render at 60 fps. The UI clock is read from simulation
state, never guessed.

- **Why:** real-time pacing belongs on the server so multiple tabs and the
  Lab share one truth. Rendering at 60 fps while the sim runs at 10 ticks/s
  needs interpolation or the world looks like stop-motion.

## D37. "Run until" conditions are data, not a query language

`conditions.ts` defines `{metric, op, value}` combined with AND/OR, and
presets ("All dead", "Population < 10", "Year 100"). No parser, no sandbox,
no eval.

- **Why:** the engine must evaluate stopping logic itself (it's the only
  authority), and data — not code — is safe and debuggable.
- **Trade-off:** only the metrics the engine exposes can be conditions; we
  deliberately did not invent client-side metrics.

## D38. Runtime vs immutable config is an engine decision

`RUNTIME_CONFIG_KEYS` is exported by the engine; `applyRuntimeConfig`
refuses everything else. The Lab's "Live tuning" panel renders *only* the
engine's runtime keys. Changing `population`, `width`, `seed`, etc. is
rejected and requires a restart.

- **Why:** some values only have meaning at world creation (you cannot
  "add 100 people to a running world" without violating determinism), and
  the engine — not the UI — decides which are safe to change.
- **What it creates:** live experimentation on rates without ever being
  able to corrupt a running world.

## D39. Restart rebuilds from an immutable copy of the base config

Every `Simulation` receives `{ ...baseConfig }`. Live tuning mutates that
copy; the base config never changes. `restart()` builds a fresh world from
the base, so an experiment is a *fixed definition* and restart is
guaranteed reproducible (tested).

- **Why:** if tuning mutated the base config, a restart would silently
  inherit a modified definition and the whole experiment would be
  meaningless.

## D40. Results are engine-computed, not client-guessed

Avg lifespan is the mean age of the dead; death causes come from the
structured event stream; the timeline comes from the day log. The client
only draws these numbers. History is stored in `localStorage` as a snapshot
of server-computed results.

- **Why:** the UI must never invent metrics (user rule). Everything shown
  either exists in the engine or is computed from the engine's own log.

---

## D41. Resources are generic and cluster-spawned (`resource.ts`)

Food is a grid; wood and stone are *nodes* — finite patches at fixed
positions with fractional quantities that regrow toward a maximum. The
type is a string union (`food | wood | stone`) and the model is shared:
adding a new material later is just a new type and a spawn rule.

Resources spawn in **clusters**, not uniformly. A uniform sprinkle gives
everywhere the same wealth and gives nobody a reason to move or trade.
Clusters create resource-rich and resource-poor regions — that *difference*
is the engine of migration and trade.

- **Why not all on the grid?** The grid made food "findable everywhere".
  Materials that can be *carried* and *exchanged* need a location, a finite
  stock, and a depletion story. A node is that story.

## D42. Food enters inventories too (harvesting), not just eating

`harvest()` stores surplus ground food when a person is not hungry and is
below `foodTargetStock`; `eat()` prefers stored food over ground food.
Without this, food could never be traded — it would always be consumed on
the spot, and "trade" would only ever mean wood for stone.

- **Why a stock target?** People carry a small pantry, not everything they
  see. `foodTargetStock` is what makes a surplus *meaningful*: above it,
  food becomes tradable; below it, it is needed.

## D43. Gathering is fractional per tick and costs movement energy

Each tick a person in range takes `gatherRatePerDay / ticksPerDay` from a
node, so a full day of uninterrupted work yields roughly the configured
rate. Gathering is *effort*: the rules burn move-cost energy unless the
person is resting, so a gatherer is a working person, not a passive hoover.
Capacity clamps the inventory (`inventoryCapacityPerType`), which forces
the eventual choice between gathering and moving.

- **Why not instant pickups?** Instant pickup with no cost would make
  resources trivial. Fractional, effortful gathering makes "how much wood
  does a person need" a real economic question.

## D44. Migration is a deterministic daily utility decision

Once per day each living adult who is not already travelling scores their
location against a coarse grid of candidates:

```
food + resources − distance − crowding + family pull
```

Each component is a normalised 0..1 term with a configurable weight. If
the current location scores below `migrationThreshold` *and* some candidate
scores strictly better, the person sets a destination and walks toward it
over the following days — no teleporting.

- **Why deterministic?** Migration must not disturb reproducibility.
  It consumes **no randomness**; the exact same world migrates identically.
- **Why a threshold, not "always move to the best"?** People should mostly
  stay put. The threshold makes migration a response to *dissatisfaction*,
  not a perpetual restlessness.
- **Why family pull?** A parent with young children should not casually
  abandon them. The pull term weighs the family's centre of mass heavily
  for people with partners/young children/living parents. It is influence,
  not control — they *can* leave.

## D45. Trade is voluntary, bilateral, and scarcity-aware — no money

`dailyTrade` lets each person exchange directly with at most one nearby
person a day. A trade only happens when both sides have a surplus of
something the other needs (`needOf` / `surplusOf` both positive), capped by
inventory and `tradeMaxAmount`. Trades strengthen relationships, write
memories, and emit events.

The **scarcity boost** scales a material's need as the world's stock of it
falls, so a depleting resource genuinely becomes more valuable — that is
what makes scarce worlds trade harder.

- **Why no money?** Money, markets and prices are Phase 4+. Trade that
  must benefit both sides is the minimal, honest version of exchange —
  and it produces relationships as a by-product, so the economy and the
  social fabric grow together.

## D46. Settlements are detected, never created

There is no "if N people, make a village" rule. `settlements.ts` only
*watches* the population: a region that stays at or above
`settlementMinPopulation` for `settlementPersistenceDays` is recorded as a
settlement; a settled region that empties for `settlementDissolutionDays`
is observed to dissolve. Detection changes nothing about behaviour.

- **Why detect, not create?** A scripted settlement is a plot, not an
  emergent outcome. Detection keeps the engine honest — the only way a
  settlement exists is that people chose to live together, and it ends the
  same way.

## D47. Aggregated and one-time resource events keep the feed readable

`resource_gathered` events are aggregated per person per resource per day
(one event instead of hundreds of ticks); `resource_depleted` fires once
per node when it first runs out; `resource_discovered` fires once per
person per node. Migration and trade events are naturally rare. Without
this, gathering alone would flood the viewer's feed.

## D48. Phase 3 stays observer-compatible and deterministic

The engine stays authoritative and the UI stays a pure observer: resources
flow through a cursor like food (`resourceSince`), the snapshot carries
settlements and resource changes, and migration/trade consume no
randomness. The deterministic guarantee is preserved and tested
(`same seed + same config → identical world`, including who migrates and
what they trade).

---

# Phase 4 — Groups, Territory, Conflict, Governance, Diplomacy
# Phase 5 — Knowledge, Language, Technology, Economy
# Phase 6 — Weather, Disease, Disasters, Climate

Phases 4-6 were shipped as one coordinated milestone. Each new system had to
be *earned* by the previous one: groups from trust, territory from groups,
conflict from territory, governance from groups, diplomacy from conflict,
knowledge/language/technology from people who could think and share,
weather/climate/disease/disasters from a land with moods. All of it had to
obey the two standing laws — **emergence, never scripts** and **one seeded
rng, byte-for-byte determinism**.

## D49. Trust is a daily, directed currency; relationships are the record

Relationships (`agent.relationships`) record *who you know and how strong
the bond is*. Trust (`agent.trust`) is a separate, directed, per-day number
that cooperation spends and that decays daily. Both exist because groups
need a stable formation signal (relationship strength) and cooperation needs
a *spendable* resource (trust) — one scale cannot serve both.

## D50. Groups are observed clusters of bonded people, never created on a calendar

`detectNewGroups` finds connected components of the relationship graph above
`groupBondThreshold` (blood family always counts) and forms a group when a
component is big enough (`groupMinSize`). There is no "when population hits
N, make a group". A group can split (weakest member + close allies break
away), merge (two friendly overlapping groups combine), and dissolve (below
`groupMinSize` or empty).

**Performance rules that had to be learned the hard way** (all three were
real bugs that made the world slow and dishonest):

1. `relationshipComponents` is an **adjacency DFS over actual relationships**,
   not an O(n²) pair scan — the daily cost is O(total bonds) per region.
2. `MAX_CONFLICTS` is enforced **during** conflict creation, not once before
   the pair loop. The first version capped before the loop, so one day could
   spawn a runaway backlog of hundreds of unresolved conflicts.
3. `memberIds` must be kept honest: dead members are pruned daily, a group
   below the minimum dissolves, and new groups never recruit people who
   already belong to another group. A bug once let 464 of 563 agents belong
   to several groups at once while claiming to be in one.

## D51. Territory and conflict make space scarce — and therefore real

A group defends the cells around its centre (`territoryClaimRadius`); strong
groups expand, weak groups shrink. Two groups whose claims overlap are in
dispute, and disputes escalate `tension → dispute → threat → confrontation`
over `conflictEscalationDays`. Fighting injures members and sours
diplomacy; resolution hands the disputed cells to the stronger side. Without
territory, groups would just sit on top of each other and "conflict" would
have no geography.

## D52. Governance is a decision rule, and the model changes the threshold

`evaluateDecision` implements three models as one rule: `consensus` (everyone
must agree), `majority` (> half), and `influence` (votes weighted by
influence). The model is a config **select** value (`governanceModel`), the
first time the schema needed a non-numeric field — a small, generalised
`SchemaField.type = "select"` with `options`.

## D53. Diplomacy is what makes war *avoidable*

`dailyDiplomacy` drifts each group's feelings toward its neighbours from
what actually happened (conflicts sour, sharing warms). An `isAllied` pair
is never drawn into a new conflict. Without it, war would be the only
outcome of proximity; diplomacy is what makes peace an emergent choice.

## D54. Knowledge is fragile because it can genuinely be LOST

Knowledge is a set of concepts with prerequisites, discovered by practice
and spread by teaching. The rule that gives it teeth:
`checkKnowledgeAndTechLoss` — run yearly — removes any concept or technology
whose last living carrier died without passing it on, and logs it once per
simulation. A civilisation's knowledge is therefore an *endangered
resource*, not an unlocked tech tree. Technology ("invention") happens only
when knowledge **and** skill meet: `better_tools` needs woodcraft +
stone_working knowledge *and* crafting ≥ 30.

## D55. Language is detected, not assigned

A language is a cluster of `MIN_SPEAKERS` people whose vocabularies match
(`vocabularySimilarity` ≥ threshold); new languages appear when a cluster no
longer matches any existing one, and isolated dialects *drift apart* yearly
(`yearlyLanguageDrift`) — the source of new languages. Exchange aligns the
more influential speaker's symbol. No group "speaks a language"; speaking is
a property of the people, and the language is the thing that *falls out*.

## D56. Weather is daily and local; climate is the region's slow baseline

Weather is per-region (`weatherRegionSize`), driven by the season plus that
region's climate plus daily noise. Climate is the same region's mean, which
random-walks yearly (`climateChangePerYear`, bounded by
`climateVariability`). The split lets a hot dry region and a cool wet region
coexist and drift independently — environment is *geography*, not a global
weather channel. Food regrowth reads weather × climate × drought
multipliers, so the land's moods have real economic weight.

## D57. Disease needs a natural entry point — and there was none

The first version of disease had transmission, recovery, immunity, mutation
and outbreak detection — but **nothing could ever create the first carrier**,
so `infected` was always 0 in any real run. `introduceDiseases` fixes the
gap: a disease with no living carrier can enter a settlement, weighted toward
dense regions ("a visitor carries it into town"). Density then multiplies
transmission, so crowded settlements are genuinely more dangerous. The lesson
mirrors D12: check "can this phenomenon *ever* start?" before shipping a
rule that only governs what happens *after* it starts.

## D58. Disasters chain their consequences back to their cause

A disaster strikes a region, hurts people, and damages food. Because
`activeDisasterEventId` records the latest disaster event, a food shortage
can be chained back to the drought/flood that caused it
(`food_shortage` events carry `relatedEventId`). Outbreaks and shortages
are therefore *explainable*, and the event feed tells a causal story instead
of a list of unrelated facts.

## D59. The Phase 4-6 emergent test is bounded and asserts live state, not the pruned event log

`eventRecords` is capped (`eventRecordCap = 5000`) so long runs prune early
events. An emergent-world test that asserted `eventRecords.some(type ===
"knowledge_discovered")` would flake. The test therefore asserts **live
state** (`metrics`, `sim.groups.length`, `sim.languages.length`,
`sim.diseaseOutbreaks`) on a bounded config (a fast, stable world where
groups, languages, knowledge, outbreaks and disasters all provably appear),
and every mechanism has its own deterministic unit test. Also learned: an
emergent test with an exploding population (reproduction 1.5/day and
abundant food) is a performance test in disguise — it ballooned to 1,400+
agents and turned a group-count bug into a hang.

## D60. Phase 7-10 randomness flows through a separate `auxRng`

Every Phase 7-10 daily phase (civilization, polity, war, infrastructure,
culture, education, economy, science, history) draws from `sim.auxRng =
seededRng(seed*37 + day*7919)`, reset at the start of the Phase 7-10 block
each day, instead of the shared core `rng`.

- **Why:** the core `rng` sequence is load-bearing — early-phase decisions,
  births, deaths and world layout all depend on it. Inserting new daily
  phases into `endDay` *between* existing ones would shift the shared
  sequence and change the whole world's history for every seed. A separate
  stream isolates the new features: toggling `civilizationEnabled` off or
  on does not perturb anything Phase 1-6 did.
- **What it creates:** backwards-compatible determinism. The same
  seed+config still reproduces byte-for-byte, and Phase 7-10 can be added,
  tuned or removed without rewriting history.
- **Trade-off:** Phase 7-10 phases can no longer share the "one sequence"
  elegance. That is the point: isolation is worth more than purity here.

## D61. Civilizations, polities, cultures and cities are *recognised*, never created

There is still no "if population > N, build a civilization/polity/culture"
rule anywhere. Each emerges only when enough *evidence* aligns and persists:

- a **polity** needs groups + settlements that persist for
  `polityRecognitionDays`;
- a **civilization** needs 4+ strands of society (language, culture,
  politics, settlements, knowledge, infrastructure) over a persistent
  population cluster — and because the ingredients are themselves lasting
  institutions, recognition is inherently persistent too;
- a **culture** is a cluster of people with similar behaviour; a **belief**
  needs a culture + knowledge and then pays a real daily food cost;
- a **city** classification is derived from real population + infrastructure
  scale.

- **Why:** recognition keeps the engine honest. A scripted threshold is a
  *plot*; recognition is a *measurement* of what the people already did.
  Because recognition consumes no agent behaviour, turning it off changes
  nothing about how people live — it only stops the label.
- **What it creates:** worlds where institutions genuinely fail. In a
  300-day default run polities and civilizations do not form at all — the
  world is nomadic and fragile — and even in rich runs civilizations
  collapse when their members die. Emergence without guarantee.

## D62. Money is earned, never assumed

A currency emerges only after a region's market has accumulated
`currencyEmergenceTrades` real exchanges. Before that, the economy runs on
barter (Phase 4) — and *that* is why money appears at all.

- **Why:** money is the product of exchange, not its prerequisite. Scripting
  a currency into existence would make Phase 9 a costume on top of Phase 4.
- **What it creates:** a visible economic story — barter → market → enough
  trading that a token becomes worth carrying. In sparse or short worlds no
  currency ever appears, and that is correct.

## D63. Advanced technology requires science, not just practice

Phase 5's technologies (better tools) are unlocked by knowledge + skill.
Phase 9's advanced technologies (writing, cartography, engineering,
printing, machinery) additionally require **science findings** — structured
investigation by educated, resourced people — and a knowledge chain
(`counting → notation → geometry → mathematics → botany → mechanics`).

- **Why:** science is not knowing a concept and not having a skill; it is
  the systematic pursuit that makes *new kinds* of invention possible. A
  world that only practices can craft better tools; it cannot invent
  printing.
- **What it creates:** a technology ladder with a real bottleneck. Science
  must be *maintained* — if the only investigators die without teaching, the
  findings vanish (see D54), so science is as fragile as knowledge.

## D64. History is a first-class, chainable record — and the archive is the "time machine"

`recordHistory` writes every meaningful fact (civilizations, polities, wars,
culture, science, infrastructure, figures) into a structured timeline;
`eventChain` walks cause-and-effect; `historyDailyPhase` records historical
figures (influential people, rulers, scientists) and takes **yearly world
snapshots**; `archiveWorld` serialises the whole world (seed + config +
stats + civilizations + wars + timeline + events) so a run can be saved,
reproduced, and compared side-by-side with another via `compareWorlds`.

- **Why:** a world that only *runs* is a clock; a world that *remembers*
  can be understood. The archive makes "time travel" concrete and honest —
  the snapshot is what the engine actually recorded, not a reconstruction.
- **What it creates:** the DEFINITION OF DONE — watch years pass, zoom into
  any point of history, and know exactly what happened and why.

## D65. Polities and civilizations do NOT always form — and that is a feature

Measured across many seeds, default dynamics produce cultures, beliefs,
languages, figures and history reliably, but polities and civilizations
typically do NOT appear in 160-300 day runs, and settlements form slowly.
The 700-day rich run showed 33 cultures, 8 beliefs, 3 currencies, 18
civilizations (all collapsed), 2 polities — and 0 wars and 0 science.

- **Why:** organised politics, war and science are *late* institutions. A
  short, hungry, nomadic world does not earn them. Scripting them to appear
  "so the user sees something" would be lying about how societies form.
- **What it creates:** honest worlds and honest tests. The integration test
  asserts cultures/beliefs/settlements/figures (which reliably emerge) and
  does NOT assert polities/civilizations (which need controlled setups).

## D66. Phase 7-10 phases are individually switchable and capped

Every Phase 7-10 module has a master switch (`civilizationEnabled`,
`polityEnabled`, `warEnabled`, `infrastructureEnabled`, `cultureEnabled`,
`educationEnabled`, `lawEnabled`, `economyEnabled`-style keys), so a world
can be run with only the phases you want. Internal work is capped to stay
fast at 1,000 agents: apprenticeship picks the best adult per region once,
crime evaluates at most 40 candidates, loans cap at 8 candidates/borrower
and 50 loans/day, charity at 8, culture divergence is skipped above 400
members, and infrastructure/school building is bounded daily.

- **Why:** Phase 7-10 adds many O(n) daily passes. Uncapped they would
  multiply into O(n²) and break the 1,000-agent target. The caps bound cost
  while preserving the emergent behaviour the mechanisms produce.
- **What it creates:** speed and sanity — a 150-agent, 450-day run completes
  in ~45s and 1,000-agent runs are feasible; turning all Phase 7-10 systems
  off matches the Phase 1-6 baseline nearly tick-for-tick.

---

## The thread through it all

Every decision was weighed against two questions:

1. **Does this earn its complexity?** Pathfinding, collision, terrain
   generation, reproduction, relationships, memory, traits, a server, a
   viewer, an experiment lab, a condition language, resources, gathering,
   migration, trade and settlements all *could* exist — each one had to
   *earn* its complexity at the moment it was added. The same discipline
   applied to groups, territory, conflict, governance, diplomacy, knowledge,
   language, technology, weather, climate, disease, disasters,
   civilizations, polities, war, infrastructure, culture, belief, class,
   inheritance, education, law, crime, markets, money, banking, taxes,
   industry, science and history.
2. **What new possibility does this create?** Food → survival. Hunger →
   a need. Movement → seeking. Limited sight → real uncertainty. Health →
   consequences. Regeneration → choices matter. Time → change. Death →
   population dynamics. Interaction → bonds. Strength → partnership.
   Partnership → birth. Inheritance → lineages. Memory → lasting bonds.
   Children → the next generation. **A viewer** → watching life emerge.
   **An experiment lab** → asking the world questions and seeing the answer.
   **Resources** → places worth going. **Gathering** → the labour of living.
   **Migration** → the decision to leave. **Trade** → exchange between
   people. **Settlements** → the places they choose to stay.
   **Groups** → people who stand together. **Territory** → space that can be
   fought over. **Conflict** → the cost of crowding. **Governance** → how a
   group decides. **Diplomacy** → how groups make peace. **Knowledge** →
   something worth passing on and losing. **Language** → shared symbols.
   **Technology** → knowledge that changes work. **Weather and climate** →
   a land with moods. **Disease** → the danger of crowds. **Disasters** →
   the land pushing back. **Civilizations** → lasting combinations of
   society, recognised when they are truly earned. **Polities** → groups
   that govern and tax. **War** → the cost of organised enmity.
   **Infrastructure** → places people build to last. **Culture** → what a
   people share and pass down. **Belief** → meaning with a real price.
   **Class** → the shape inequality takes. **Inheritance** → wealth that
   outlives its owner. **Education** → what the next generation is taught.
   **Law and crime** → the rules of living together and the cost of breaking
   them. **Markets and money** → exchange that becomes an economy.
   **Banking** → saving, lending, and the risk of default. **Taxes and
   public goods** → the state that spends. **Industry** → raw land turned
   into goods. **Science** → investigation that invents new kinds of tools.
   **History** → a world that remembers itself.

Phase 10 completes the arc: a world you can watch, question, and revisit at
any point in its past.

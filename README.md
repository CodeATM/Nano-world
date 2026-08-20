# Artificial World — Phases 1-10: From Bodies to Deep History

> We are not programming a civilization.
> We are programming the rules of a world and allowing civilization to
> potentially emerge from those rules.

**Phase 1 proved** that 100 simple people with bodies (hunger, energy,
health) and legs can survive and die in a deterministic small world.

**Phase 2 added** families, traits, memory, relationships and children.

**Phase 2.5/2.6 added** a way to *watch* and *experiment*: a zero-dependency
web server with an arcade-style live viewer and an Experiment Lab. You can
configure a world (population, food, rates, seed), run it until a condition
is met, pause, restart, tune it live, and read its results — all without
changing a single simulation rule. The engine stays authoritative: the UI
only observes and sends observer commands.

**Phase 3 added** the conditions that make *society* possible: **material
resources** (wood and stone in uneven clusters), **gathering** into
carried inventories, **migration** toward better land, **trade** between
people, and **settlements** that are *detected* (never scripted) when a
group of people keeps living together.

**Phases 4-6 added** the conditions that make *civilization* possible:
**groups** that form from trust and cooperation, **territory** that can be
disputed, **conflict** and **diplomacy** between groups, **governance**
(how a group decides), **knowledge** that can be discovered, taught and
*lost*, **language** that forms and diverges, **technology** invented from
knowledge + skill, and a living **environment** — weather, seasons,
climate, **disease** that spreads through crowds, and **disasters** that
strike regions.

**Phases 7-10 added** the institutions that make *history*: **civilizations**
that are *recognised* (never scripted) when enough strands of a lasting
society align, **polities** that govern and tax with real treasuries,
**organized war**, **infrastructure** and **city** classification, **culture**
and **belief systems** with real costs, **social class**, **inheritance**
and **dynasties**, **education**, **law** and **crime**, **markets,
money, banking, taxes, public spending and industry**, **science** that
unlocks advanced technology, and a **deep history** — structured timeline,
historical figures, yearly world snapshots, archives and world comparisons.
Every institution is a real object in the engine with real effects and a
real life cycle; none is a label the UI pastes on.

This is a rule-driven, deterministic simulation in TypeScript (zero
runtime dependencies). There is no plot, no scripted story, and no LLM.
Whatever happens — survival, starvation, partnership, birth, migration,
trade, settlement, group formation, war, peace, invention, language,
outbreak, disaster, death, culture, belief, dynasty, currency, science,
civilization, collapse — *emerges* from the rules.

## Quick start

Requires **Node.js 24+** (runs TypeScript natively, no build step).

```bash
npm install      # installs dev tooling (typescript + types, for typechecking only)
npm run typecheck
npm test         # 214 tests: engine rules + observation layer + HTTP API
npm start        # opens http://localhost:8099 (the viewer + Experiment Lab)
npm run cli      # the original 60-day command-line simulation
```

### Using the web app

1. `npm start`, then open `http://localhost:8099`.
2. In the **Lab**, name a world, pick a preset (Classic, Tiny, Booming,
   Harsh, Dense, **Civilized, Mercantile, Scientific era**), tweak the
   schema-driven settings (Resources / Trade / Migration / Settlements /
   **Groups / Territory / Conflict / Governance / Knowledge / Language /
   Weather / Disease / Disasters / Climate / Civilization / Polity /
   Infrastructure / Culture / Society / Economy / Industry / History**
   groups, including select fields like the governance model), choose
   a random seed (or your own), pick a **Run until** condition, and press
   **Run experiment**.
3. In the **World** view: play/pause, step one day, restart, or change
   speed. Drag to pan, scroll to zoom, click a person to inspect them
   (family, traits, relationships, memories, inventory, region, trade
   partners, **group + trust, skills + knowledge + languages, disease +
   immunities, polity + civilization + culture + belief + social class,
   wealth + savings + debt, science findings**), press **Enter** to follow
   them, or press **d** for a debug overlay. Use the toolbar toggles to
   overlay **food, resources, groups, conflicts, weather, disasters,
   drought, polities, civilizations, wars, infrastructure and cultures** on
   the map.
4. Watch the map: wood appears as brown dots and stone as gray squares;
   a dashed line shows where the selected person is migrating; settlements
   appear as gold circles with their population count; group members carry
   their group's color; conflicts and disasters appear as markers; sick
   people have a red ring; polities are dashed territory rings,
   civilizations double gold rings, wars red crossed markers, infrastructure
   small glyphs, cultures soft coloured halos.
5. Use **Live tuning** to change rates the engine allows mid-run
   (everything else needs a restart — the engine decides).
6. When the world ends or a run-until condition fires, open **Results**
   for the summary (trades, migrations, settlements, **groups, conflicts,
   languages, knowledge, technologies, outbreaks, disasters,
   civilizations, polities, wars, cultures, beliefs, currencies, dynasties,
   science findings, figures, history, snapshots**) and timeline
   (population, food, wood, stone, groups, knowledge, infected,
   civilizations, polities, wars, cultures, currencies).

### The command line is still there

```bash
npm run cli                       # 60 days, default config, seed 12345
node main.ts --days 1000          # a thousand days instantly
node main.ts --seed 999 --initial-food 200 --population 100
node main.ts --visualize-every 20 # print an ASCII map every 20 days
node main.ts --inspect 42         # inspect one person at the end
node main.ts --events 20          # show the last 20 logged events
node main.ts --quiet              # only the final summary
node main.ts --wood 0 --stone 0   # no materials: no gathering, no trade
node main.ts --trade-enabled 0    # trade off (economy experiment)
node main.ts --migration-threshold 0.9  # everyone unhappy: mass migration
```

Any numeric flag works the same way: `--wood`, `--stone`,
`--wood-regen`, `--stone-regen`, `--gather-rate`, `--trade-range`,
`--group-min-size`, `--conflict-enabled`, `--governance-model`,
`--disease-transmission`, `--disaster-chance`, and the on/off switches
like `--gathering-enabled`, `--trade-enabled`, `--migration-enabled`,
`--group-enabled`, `--knowledge-enabled`, `--language-enabled`,
`--weather-enabled`, `--disease-enabled`, `--disaster-enabled` take `0`
or `1`. The final summary reports wood/stone remaining, trades,
migrations, settlement formations/dissolutions, and the Phase 4-6
aggregates.

## Project layout

```
config.ts           Every tunable value of the simulation (the rules as data)
rng.ts              One seeded PRNG + helpers — the source of determinism
world.ts            The grid world: land, water, food; resources; spawn/regrowth
resource.ts         The generic resource model: types, nodes, clustered spawning
agent.ts            A person: body, family, traits, memories, inventory + decisions
rules.ts            The body's rules: hunger, energy, sickness, aging, health, death
memory.ts           Bounded, dated memories with importance-based pruning
traits.ts           The five inherited trait modifiers, inheritance + mutation
relationships.ts    Directed relationship strengths, growth and decay
society.ts          Daily social phase (interactions, partnerships, reproduction) + trade
regions.ts          Region-grid helpers shared by migration, settlements, disease
migration.ts        Why and where people move: daily utility-based decisions
settlements.ts      Settlement detection: persistent clusters, formation, dissolution
trust.ts            Directed daily trust that cooperation earns and spends
skills.ts           Per-agent skills that grow from practice and unlock technology
groups.ts           Group formation, membership, cooperation, split/merge/dissolve
governance.ts       Group decisions: influence, leaders, consensus/majority/influence
territory.ts        Claimed cells a group defends, expands and shrinks
conflict.ts         Escalating conflicts between groups with overlapping claims
diplomacy.ts        Group-to-group relations that make war avoidable
knowledge.ts        Knowledge concepts, teaching, loss, and technology invention
language.ts         Per-person vocabularies, language detection and divergence
weather.ts          Per-region daily weather driven by season + climate
climate.ts          Slow regional climate baselines that drift yearly
disease.ts          Diseases: introduction, transmission, immunity, outbreaks
disasters.ts        Floods, droughts, wildfires, storms, earthquakes
civilization.ts     Civilization recognition, fragmentation, collapse (Phase 7)
political.ts        Polities: recognition, cohesion, leadership, treasuries (Phase 7)
war.ts              Organized war between polities (Phase 7)
infrastructure.ts   Roads/storage/wells/bridges/irrigation + city classification (Phase 7)
culture.ts          Culture, belief systems, class, inheritance, dynasties (Phase 8)
education.ts        Teaching, schools, law, crime (Phase 8)
economy.ts          Markets, money, banking, taxes, public spending, industry (Phase 9)
science.ts          Science findings that unlock advanced technology (Phase 9)
history.ts          Deep history: timeline, figures, snapshots, archives, comparisons (Phase 10)
simulation.ts       The fundamental loop and the time model
stats.ts            Day summaries, population statistics, agent inspection
view.ts             ASCII visualization (pure function, never mutates state)
observe.ts          The observer boundary: snapshots, metrics, agent detail, results
conditions.ts       "Run until" conditions (declarative, engine-evaluated)
config-schema.ts    Experiment field schema the Lab form is driven from
validation.ts       Config validation: bounds, internal consistency, runtime keys
experiment.ts       Experiment model + registry (lifecycle, pacing, buffered state)
server.ts           Zero-dependency HTTP server: REST API + pacing + static UI
public/             The browser client (plain HTML/CSS/JS + Canvas 2D)
main.ts             Command-line entry point
tests/              Test suite proving every rule works
docs/               This project's full documentation
```

## Where to read what

| Topic                            | File                    |
| -------------------------------- | ----------------------- |
| The fundamental loop, every module and function | `docs/ARCHITECTURE.md` |
| The complete ruleset and every tunable value    | `docs/RULES.md`         |
| Every design decision and why                    | `docs/DECISIONS.md`     |

## Current behavior (default config, seed 12345)

- 100 people start scattered across a 50×50 world with 400 food, plus
  wood and stone deposits in a few uneven clusters.
- They wander, get hungry, see food within 4 cells, walk to it, eat, rest
  when tired, and occasionally fall sick.
- People have a **sex**, and nearby adults who like each other enough
  (relationship strength ≥ 60) become **partners**. Partners may have
  **children**, who are born with **traits inherited from both parents**
  (with occasional small mutations).
- Children stay close to a living parent, follow them around, and depend
  on them for food until they reach adulthood at **14**.
- People **remember** important events (births, deaths, meetings) and
  forget trivial ones; a strong shared memory keeps a relationship alive.
- When not hungry, people **gather** nearby wood and stone into their
  inventory (a few units a day), harvest surplus ground food to carry,
  and eat stored food before food on the ground.
- People weigh where they live (food, resources, crowding, nearness of
  family) against other parts of the map once a day and, if a clearly
  better place exists, **migrate** there — walking, never teleporting.
- Nearby people with a surplus of something the other needs **trade** it
  directly (no money); every trade deepens their relationship and their
  memory of each other, and gets more likely as a resource runs out.
- When a group of people stays together in one region for long enough,
  the engine **detects a settlement** — purely an observation, nothing
  forces or creates it, and it dissolves if the people drift away.
- Clusters of bonded people become **groups**, which share food, cooperate
  (helping costs energy and builds trust), decide together under their
  governance model, and can split, merge or dissolve. Groups claim
  **territory**, and overlapping claims can escalate into **conflicts**
  that injure and kill — or be avoided through **diplomacy** and
  alliances.
- People **discover knowledge** by practising, teach it to trusted others,
  and **invent technology** when knowledge meets skill (better tools
  gather faster, farming harvests more, navigation cheapens travel,
  medicine speeds recovery). Knowledge that nobody remembers is **lost**.
- **Languages** form from shared symbols, spread to newborns, and diverge
  when communities drift apart.
- The land has **weather** (per-region, driven by season and **climate**),
  **diseases** can enter a settlement and spread through crowds, and
  **disasters** (floods, droughts, wildfires, storms, earthquakes) strike
  regions and can cause food shortages.
- Where people live together long enough, the engine **recognises
  polities** (groups + settlements that persist) and, when enough strands
  of society align (language, culture, politics, settlements, knowledge,
  infrastructure), a **civilization**. Serious conflicts between polities
  become **organized war**. Settlements and polities build
  **infrastructure** (roads, storage, wells, bridges, irrigation) and are
  classified as village/town/city/major city from real scale.
- People who share behaviour form **cultures** that spread to children and
  neighbours; cultures can diverge. **Belief systems** emerge from culture
  + knowledge and carry a real daily food cost with real effects. **Social
  class** is derived from real wealth/skill/influence and changes with
  life; wealth and property pass to children (**inheritance**) and durable
  families become **dynasties**. **Schools** teach, **laws** are adopted by
  polities, and **crime** emerges from need and inequality.
- **Markets** track supply, demand and prices per region; a **currency**
  emerges only after enough real exchange; the wealthy **save, lend and
  earn interest**, loans can **default**; polities **tax** and **spend** on
  public goods; **industry** turns raw resources into goods. **Science**
  findings (by educated, resourced investigators) unlock the advanced
  technologies — writing, cartography, engineering, printing, machinery.
- The world **remembers itself**: a structured history of civilizations,
  polities, wars, culture, science and infrastructure; **historical
  figures** worth remembering; yearly **world snapshots** you can revisit;
  and a reproducible **archive** of any run.
- Some die: of starvation if they cannot find food, of accumulated
  hardship if their health reaches zero, in a conflict, of disease, and —
  much later — of old age.
- **Same config + same seed always reproduce the same world** — in the
  viewer, in the lab, and across restarts. Observation never touches the
  randomness, so watching cannot change the outcome.

## Design constraints (this phase)

- **Deterministic:** same seed + same config = identical simulation,
  including who partners with whom, which children are born, where people
  migrate and what they trade. Migration and trade consume no randomness;
  gathering/regen use only the shared seeded rng; Phase 7-10 draws from a
  separate daily `auxRng` so new phases never perturb the core sequence.
- **No hardcoded rules:** every behavior value lives in `config.ts`.
- **Zero runtime dependencies:** even the server, viewer and lab use only
  the Node standard library (`node:http`, `node:fs`, Canvas 2D in the
  browser). No framework was added for aesthetics.
- **The engine is authoritative:** the UI never mutates the world. It
  renders snapshots, sends observer commands (play/pause/step/restart/
  speed), and asks the engine to apply only the config keys the engine
  marks as runtime-changeable. Any other "UI controls world state" idea
  is rejected by design.
- **Emergent, not scripted:** groups, settlements, languages, knowledge,
  technology, conflict, disease, disasters, polities, civilizations,
  cultures, beliefs, currencies and cities are *recognised or started by
  rules* — no "when N people, make a village" or calendar-driven plot
  exists anywhere. Institutions appear only when the people truly earn
  them, and they can collapse.
- **No over-engineering:** one small file per concept, stdlib only.
- **No story:** nothing is written to "create a civilization". Only the
  conditions exist (food, hunger, movement, attraction, kinship, memory,
  resources, trade, migration, trust, groups, knowledge, language,
  weather, disease, culture, economy, science). Whatever emerges, emerges.

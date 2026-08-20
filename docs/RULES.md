# The Rules of the World

This is the **complete specification** of how the world behaves through
Phase 10. Every number below is a value in `config.ts` — nothing is hardcoded
in the logic. To run an experiment, change these values; to understand the
world, read this document.

---

## 1. Time

- **1 tick = 1 hour.** The simulation advances in ticks.
- **24 ticks = 1 day.**
- **365 days = 1 year.**
- Simulation time is independent of real time. `sim.run(365)` simulates a
  year instantly.

All body rules below are written as **per-day** amounts and converted to
per-tick amounts inside `rules.tick()` by dividing by `ticksPerDay`.

---

## 2. The world

| Rule                                  | Value (default) |
| ------------------------------------- | --------------- |
| Grid size                             | 50 × 50         |
| Fraction of the grid that is water    | 0.15            |
| Starting food                         | 400 units       |
| Max food per cell                     | 10 units        |
| Food regrowth                         | 8% per land cell per day |
| Starting wood                         | 500 units in clusters |
| Wood regrowth                         | 0.4 per node per day |
| Starting stone                        | 300 units in clusters |
| Stone regrowth                        | 0 (never regenerates) |

**Terrain.** Water is placed as random-walk blobs until ~15% of the grid
is covered. It forms connected lakes. People cannot walk on water.

**Food.** Scattered on land at world start, never on water, never above 10
per cell. Each day, every land cell independently has an 8% chance to grow
1 food (respecting the cap).

**Material resources.** Wood and stone live as *nodes* — fixed patches with
a finite quantity that slowly regrows toward a maximum. They are spawned
in a few clusters, so some regions are rich and others poor. Wood regrows
slowly; stone never does, so stone deposits genuinely run out — that
scarcity is a driver of trade and travel.

---

## 3. A person

| Stat           | Meaning                                             | Start value          |
| -------------- | --------------------------------------------------- | -------------------- |
| `age`          | Years, fractional                                   | random 18–40         |
| `health`       | 0 = dead, 100 = perfect                             | random 90–100        |
| `hunger`       | 0 = full, 100 = starving                            | random 20–70         |
| `energy`       | 0 = exhausted, 100 = full                           | random 50–100        |
| `sick`         | True while ill                                      | false                |
| `position`     | `(x, y)` cell                                       | random land cell     |
| `sex`          | `"male"` or `"female"`                              | random               |
| `generation`   | Starters = 1; a child = max(parents) + 1            | 1                    |
| `traits`       | 5 inherited modifiers (see §11)                     | random within ±0.1   |
| `parents`      | References to both parents (persist after death)    | —                    |
| `children`     | References to born children                         | —                    |
| `partner`      | Current partner, if any                             | none                 |
| `relationships`| Directed feelings toward others                     | —                    |
| `memories`     | Bounded list of dated memories                      | —                    |

---

## 4. Perception

A person sees food only within **4 cells** (Manhattan distance) —
`viewRadius`. This is the *only* world-knowledge a person acts on.
They do not know the world's food total, the population, or anything about
other people unless someone is physically close enough to interact
(`relationshipInteractionRange`, §8).

**Consequence:** starvation is caused by *not finding* food, not by food
not existing.

---

## 5. Decisions (each tick, in priority order)

```
1. If hunger >= hungerEatThreshold (50) AND food is on this cell
       -> stay and eat (stored food first, then ground food)
2. If hunger >= hungerSevere (70) AND food is visible within viewRadius
       -> take one step toward the nearest food
3. If energy <= energyLow (20)
       -> rest in place (energy recovers)
4. If a child (age < adultAge 14) with a living parent:
       - farther than childFollowRange (4) from the parent -> follow the parent
       - very hungry but no food seen                       -> search on its own
       - otherwise                                          -> rest with the family
5. If migrating (a destination chosen in the daily phase):
       - arrived (within gatherRange)  -> settle in place, drop the target
       - otherwise                     -> take one step toward the destination
6. If gatheringEnabled (1) AND hunger < hungerEatThreshold:
       - food stock below foodTargetStock AND food here -> stay, harvest
       - resource node in gatherRange                    -> stay, gather
       - resource node in gatherScanRange                -> take one step toward it
7. Otherwise
       -> wander to a random adjacent land cell
```

Movement never enters water and never leaves the world. If the chosen step
is blocked, the person wanders instead. Movement is 4-directional and
greedy (no pathfinding).

**Eating order:** stored food (carried/gathered/traded) is consumed before
food on the ground, so people actually eat what they carry and trade.

**Why children rest and follow:** children depend on adults. They cluster
near a parent (which creates family clusters on the map), follow when the
parent leaves, and rest with the family. But a starving child leaves to
search for food, and an exhausted child always stops to recover (step 3
comes before step 4) — otherwise children either starve in place or chase a
parent forever and die of exhaustion.

---

## 6. The body (each tick, in order)

Every rate below is multiplied by the person's matching trait (see §11).
With all-zero traits, the numbers are exactly these.

### 6.1 Aging
`age += 1 / (ticksPerDay × daysPerYear)` — exactly one hour of life.

### 6.2 Hunger
`hunger += 12 / ticksPerDay` per tick → **rises 12 per day**.
Eating is the only thing that lowers it. Clamped at `hungerMax` (100).

### 6.3 Energy
- **Moving** (not resting): `energy -= 20 / ticksPerDay` → loses 20/day.
- **Resting**: `energy += 60 / ticksPerDay` → gains 60/day.
- Clamped to `[0, energyMax (100)]`.

### 6.4 Sickness
- Healthy: `chance = 1% / day` of becoming sick.
- Sick:
  - loses `8 / ticksPerDay` health → **8 health/day** while ill;
  - recovers with `chance = 25% / day`.

### 6.5 Health damage (from neglect)
- If `hunger >= hungerSevere (70)`: lose **6 health/day**.
- If `energy <= 0` (exhausted): lose **4 health/day**.

### 6.6 Health recovery
If the body is **coping** — hunger below 70, energy above 0, and not sick
— it regains **5 health/day** (capped at 100).

### 6.7 Death

Checked in this exact order:

1. `health <= 0` → **"health reached zero"** (accumulated hardship: hunger,
   exhaustion, sickness).
2. `hunger >= 100` → **"starvation"**.
3. Older than `oldAgeStart` (65): each day, a risk of **8% per year above
   65** (`(age − 65) × 0.08 / 365`).

Dead people stop acting and stop being counted as living. They are **not
removed**: they remain as historical data so their children and
grandchildren can still trace them. Their living family receives a
high-importance "death" memory.

---

## 7. Life stages

| Stage   | Condition              | Behaviour                                       |
| ------- | ---------------------- | ----------------------------------------------- |
| child   | `age < 14`             | Follows/rests with a parent (§5), cannot partner |
| adult   | `14 <= age < 50`       | Can form partnerships and reproduce             |
| elder   | `age >= 50`            | Can still reproduce, but closer to old age      |

---

## 8. Relationships and interactions

Every agent holds **directed relationships** (`agent.relationships`): each
entry is `{agentId, type, strength}` with strength 0–100. Family ties are
created at birth (parent/child = 90, sibling = 70) and at partnership
(partner, strength = at least the threshold).

Each day, during the social phase, in order:

**8.1 Interactions.** Each alive agent, with chance
`interactionProbabilityPerDay` (80%), interacts with one random alive agent
within `relationshipInteractionRange` (3) cells. The interaction is one of:

| Kind        | Weight | Strength gained | Memory importance |
| ----------- | ------ | --------------- | ----------------- |
| `greet`     | 3      | 5               | 25                |
| `talk`      | 3      | 10              | 50                |
| `spend_time`| 2      | 15              | 75                |
| `help`      | 1      | 20              | 100               |

Both sides gain strength on their relationship to each other and both
remember the meeting. **This is how bonds form:** repeated contact with the
same person grows the strength.

**8.2 Partnerships.** A single adult (no partner) looks at nearby adults of
the opposite sex who are **not blood family**. If their relationship
strength to that person is at least `partnerThreshold` (60), they become
partners (the strongest relationship wins). The relationship is relabeled
`partner` at strength = max(threshold, current). Partners share a
household in the sense that they can reproduce.

**8.3 Decay.** Each day, every relationship loses strength:
- **friends**: `relationshipDecayRate` (0.2) per day;
- **family** (parent/child/sibling/partner): `familyDecayRate` (0.05) per
  day;
- if the agent holds a **meaningful memory** of the other person
  (importance ≥ `memoryEffectThreshold` 50), that relationship's decay is
  **halved** — people you remember well stay close.

---

## 9. Reproduction and children

A partner pair may have a child each day if **all** hold:

1. Both are **adults** (age ≥ 14).
2. Both are at least `reproductionAge` (16) years old.
3. Both have health ≥ `reproductionMinHealth` (70).
4. They are **not blood family** (parent/child/sibling — §8.2 already
   prevents this, but the rule stands).

Probability per day = `reproductionProbabilityPerDay (0.006) × (1 + couple's
average fertility trait)`. So a more fertile couple conceives more often.

**At birth:**
- The child gets a unique id, age 0, a fresh healthy body, and
  **traits inherited from both parents** (§11).
- `child.parents`, `mother.children`, `father.children` are updated.
- Sibling relationships (strength 70) are created with every existing child
  of either parent; parent/child relationships (strength 90) are created.
- The parents remember the birth; the baby remembers being born.
- The child starts on the mother's cell, in generation `max(parents)+1`.

Children take `adultAge` (14) years to reach adulthood — so a full
population replacement takes at least a generation.

---

## 10. Memory

Each agent holds up to `memoryCapacity` (50) dated memories. When a memory
is added beyond capacity, the lowest-importance memories are forgotten
first — so **important events survive, small talk fades**.

| Event       | Importance | Created by                          |
| ----------- | ---------- | ----------------------------------- |
| `interaction` | 25–100   | Every social meeting                |
| `partnership` | 70       | Becoming partners                   |
| `child_birth` | 90       | Parent of a newborn                 |
| `birth`       | 5        | The newborn itself                  |
| `death`       | 80       | Living family of someone who died   |

A memory with importance ≥ `memoryEffectThreshold` (50) is "meaningful"
and slows relationship decay with that person (§8.3).

---

## 11. Traits

Five inherited modifiers, each clamped to `[traitMin, traitMax] =
[-0.5, 0.5]`:

| Trait                | Effect on the body                                  |
| -------------------- | --------------------------------------------------- |
| `health`             | Softens health damage (hunger/exhaustion)           |
| `hungerResistance`   | Slows hunger gain                                   |
| `movement`           | Lowers the energy cost of moving                    |
| `energy`             | Improves energy recovered while resting             |
| `fertility`          | Raises/lowers the chance of conceiving              |

**Inheritance.** A child's trait = `(parentA + parentB) / 2`, then each
trait independently mutates with chance `traitMutationChance` (20%) by up
to `traitMutationStrength` (0.05) in either direction, then is clamped.
Mutation is what lets a lineage drift and sometimes improve; inheritance is
what keeps children like their parents.

Starters get random traits within `±traitStartSpread` (±0.1) — near
average, so initial variety is small and inheritance does the work.

---

## 12. Resources, gathering and inventory

**Inventory.** Every person carries a generic inventory, one entry per
resource type, each capped at `inventoryCapacityPerType` (30). Food is a
carried resource too — that is what lets meals be stored and traded.

| Rule                                       | Value (default) |
| ------------------------------------------ | --------------- |
| Gathering enabled                          | 1 (on)          |
| Gather rate                                | 12 units/day    |
| Gather range (must stand next to the node) | 1 cell          |
| Gather scan (how far a node is noticed)    | 8 cells         |
| Carry capacity per resource type           | 30 units        |
| Food stock target                          | 10 units        |
| Material stock target                      | 10 units        |

**Gathering** is fractional per tick (`gatherRatePerDay / ticksPerDay`,
so 12 units/day at 24 ticks/day = 0.5 per tick) and only happens when the
person is *not hungry* and has capacity. Gathering is effort — the move
energy cost is burned unless resting — so gathering is labour, not
automatic hoarding. A person picks a node within `gatherScanRange`, walks
to it, works it while in `gatherRange`, and switches when it runs out or
they are full.

**Harvesting.** When not hungry and below `foodTargetStock`, a person
standing on ground food stores one meal into the inventory instead of
eating it. This is the rule that makes food *tradable*.

**Eating.** Stored food is eaten before ground food.

**Depletion.** When a node hits zero it stops yielding. Wood regrows
(0.4/day); stone never regrows by default, so stone deposits are finite —
and their scarcity is exactly what makes trade and travel happen.

---

## 13. Migration

Once per day (in the daily phase), every living adult who is not already
travelling decides whether their current home is good enough:

| Rule                     | Value (default) |
| ------------------------ | --------------- |
| Migration enabled        | 1 (on)          |
| Migration threshold      | 0.40            |
| Sample grid step         | 4 cells         |
| Region size (scoring)    | 5 cells         |
| Food weight              | 1.0             |
| Resource weight          | 0.8             |
| Family weight            | 0.5             |
| Distance weight          | 0.2             |
| Crowding weight          | 0.6             |

Each candidate location is scored as:

```
food + resources − distance − crowding + family pull
```

(food/resource/crowding normalised to the world's maximums; family pull is
how close the candidate is to the family's centre of mass, weighted by the
number of living partner/young-children/parents).

If the current location scores **below `migrationThreshold`** AND some
candidate scores strictly better, the person sets a destination and walks
toward it over the following days. Migration consumes **no randomness** —
it is a pure function of world state, so determinism is untouched.

---

## 14. Trade

Once per day (in the daily phase), each person may exchange with **at most
one** nearby person (`tradeRange` 4 cells):

| Rule                      | Value (default) |
| ------------------------- | --------------- |
| Trade enabled             | 1 (on)          |
| Trade range               | 4 cells         |
| Max trade amount          | 5 units         |
| Relationship growth/trade | 8 strength      |
| Scarcity boost            | 2 (max extra need) |

A trade happens only when **both** sides have a surplus of something the
other needs (`needOf` > 0 and `surplusOf` > 0 for both) — no money, no
coercion. Need is scaled by scarcity: as the world's stock of a material
falls, the remaining deposits become more valuable, so depleted worlds
trade harder. The exchange is bilateral and capped by inventory and
`tradeMaxAmount`. Every trade strengthens the relationship between the two
people, writes a memory, and is logged as `trade_completed`.

---

## 15. Settlements

Settlements are **detected, never created**. The engine only watches the
population:

| Rule                        | Value (default) |
| --------------------------- | --------------- |
| Min population              | 8 people/region |
| Region size                 | 8 cells         |
| Persistence days            | 5 days          |
| Dissolution days            | 5 days          |

A region that stays at or above `settlementMinPopulation` for
`settlementPersistenceDays` consecutive days is recorded as a settlement
(marker at the region centre, population tracked daily). A settled region
that drops below the minimum for `settlementDissolutionDays` is observed
to dissolve. Nothing in the simulation changes when either happens — the
people keep doing what they were doing.

---

## 16. Trust and skills

Two per-agent numbers that everything social builds on:

| Rule                  | Value (default) |
| --------------------- | --------------- |
| Trust range           | 0–100 (directed) |
| Trust decay           | `trustDecayPerDay` (0.1) |
| Skill range           | 0–100 per skill |
| Skill gain            | `skillGainPerDay` × today's practice (capped at 5 acts) |
| Skill decay           | `skillDecayPerDay` (0.1) |

**Trust** is directed (my trust in you ≠ your trust in me), clamped to
[0, 100], and decays toward zero every day. Cooperation earns it on both
sides — a shared history of help is what makes a group a group.

**Skills** (`gathering`, `farming`, `crafting`, `building`, `navigation`,
`medicine`, `trading`) grow from what a person actually *did* today and
decay when unused. Skills unlock technology (§21).

---

## 17. Groups

| Rule                            | Value (default) |
| ------------------------------- | --------------- |
| Groups enabled                  | 1 (on)          |
| Bond threshold                  | 50              |
| Minimum group size              | 5 people        |
| Join threshold                  | 40              |
| Leave threshold                 | 25              |
| Cohesion recompute              | every 7 days    |
| Resource share target           | 8 units         |
| Max group size                  | 50 (engine constant) |

**Formation.** Each day the engine finds connected components of the
relationship graph above `groupBondThreshold` (blood family always bonds).
A component of ≥ `groupMinSize` **ungrouped** people becomes a group — it is
*observed*, never scripted.

**Membership.** A lone adult within the group's radius with an average bond
≥ `groupJoinThreshold` joins. A member who is far away, or unhappy while
cohesion is low, leaves. **Dead members are pruned**, and a group that drops
below `groupMinSize` dissolves — so the group count stays honest.

**Lifecycle.** A group can **split** (its weakest-bonded member, plus close
allies, breaks away into a new group), **merge** (two friendly, overlapping
groups combine), and **dissolve**. `cohesion` measures how well the group is
holding together; `influence` is the internal pecking order.

**Cooperation.** Each day, with `cooperationChancePerDay`, a member helps a
trusted neighbour — feeding the starving, helping gather, protecting
children. Helping **costs energy** and grows trust on both sides:
cooperation is never free.

---

## 18. Governance

A group decides together. The decision rule follows its `governanceModel`
(a select value — `consensus`, `majority`, or `influence`):

| Model       | Agreement threshold                      |
| ----------- | ---------------------------------------- |
| `consensus` | every living member agrees               |
| `majority`  | more than half the members agree         |
| `influence` | agreeing members' influence > half of total |

The **leader** is the most influential living member. Influence comes from
resources and skill (`computeInfluence`), bounded and recomputed on the
cohesion cycle. Decisions (share food, restrict sharing, expand) feed
`recentSuccesses`/`recentFailures`, which move cohesion up or down.

---

## 19. Territory and conflict

| Rule                          | Value (default) |
| ----------------------------- | --------------- |
| Territory enabled             | 1 (on)          |
| Claim radius                  | 8 cells         |
| Expand chance                 | 15%/day         |
| Conflict enabled              | 1 (on)          |
| Escalation days per stage     | 14              |
| Resolution chance             | 20%/day         |
| Injury chance (per fight)     | 40%/day         |
| Death chance (per fight)      | 5%/day          |
| Max open conflicts            | 40 (engine constant, enforced during creation) |

**Territory.** A group claims the cells within `territoryClaimRadius` of its
centre. Strong groups (more members/influence) expand; weak groups shrink.
Two claims that overlap are disputed.

**Conflict.** Disputed pairs of groups may enter a conflict, which escalates
`tension → dispute → threat → confrontation`, one stage per
`conflictEscalationDays`. In confrontation the groups fight each day:
members are injured (`conflictInjuryChancePerDay`) or killed
(`conflictDeathChancePerDay`), and the groups' relationship sours. With
`conflictResolutionChancePerDay` the conflict resolves and the disputed
cells go to the stronger side. Allies (`isAllied`, §20) are never drawn into
a new conflict.

---

## 20. Diplomacy

Every group has a directed `diplomacy` score (−100…100) toward each
neighbour, drifted daily from what actually happened: conflicts and fights
sour it, sharing food and success warm it. Scores above 40 are **allied** —
allied groups never start a new conflict with each other — and friendly
groups may merge (§17).

---

## 21. Knowledge, language and technology

| Rule                              | Value (default) |
| --------------------------------- | --------------- |
| Knowledge enabled                 | 1 (on)          |
| Discovery chance (practice day)   | `knowledgeDiscoveryChancePerDay` (0.1) |
| Teaching chance                   | `knowledgeTeachingChancePerDay` (0.2) |
| Transmission chance               | `knowledgeTransmissionChancePerDay` (0.05) |
| Language enabled                  | 1 (on)          |
| Divergence chance per year        | `languageDivergenceChancePerYear` |
| Technology enabled                | 1 (on)          |

**Knowledge.** A concept is discovered by an agent who practises in its
domain with all prerequisites met. It spreads through teaching trusted
people nearby and through social contact. **Every year, any concept whose
last living carrier died without passing it on is LOST — logged once per
simulation.** Knowledge is an endangered resource.

**Language.** Vocabulary is per-agent symbols per concept. People exchange
symbols during interaction (the more influential speaker's symbol wins),
newborns inherit vocabulary, and **languages are detected** from clusters of
`MIN_SPEAKERS` people whose vocabularies match. Isolated dialects drift
apart yearly — that divergence is the source of new languages.

**Technology.** A person who holds the right knowledge **and** the right
skills invents a technique (e.g. `better_tools` = woodcraft + stone_working
knowledge + crafting ≥ 30). Technology has real consequences elsewhere in
the engine: better tools gather faster, food preservation makes stored meals
last longer, farming harvests more, navigation cheapens travel, medicine
speeds recovery.

---

## 22. Weather, seasons and climate

| Rule                    | Value (default) |
| ----------------------- | --------------- |
| Weather enabled         | 1 (on)          |
| Weather region size     | 8 cells         |
| Seasons enabled         | 1 (on)          |
| Climate enabled         | 1 (on)          |
| Climate drift per year  | 0.03            |
| Climate variability     | 0.15            |

**Seasons** follow the year cycle (`spring → summer → autumn → winter`) and
produce a normalised temperature/rainfall curve — pure math, no randomness.

**Weather** is **per-region** and daily: each `weatherRegionSize` region's
weather is drawn from its climate plus the season plus daily noise. Weather
has real economic weight — rain grows food (regrow multiplier 1.4), storms
make travel cost more, heat dries the ground.

**Climate** is a region's slow baseline, which random-walks each year within
`climateVariability`. Desirable climates grow food faster and spread disease
more slowly; the world can contain hot dry and cool wet regions at the same
time.

---

## 23. Disease and disasters

| Rule                                   | Value (default) |
| -------------------------------------- | --------------- |
| Disease enabled                        | 1 (on)          |
| Initial diseases                       | 4               |
| Transmission chance (per contact day)  | 0.02            |
| Density factor                         | 0.15            |
| **Introduction chance (no carrier)**   | `diseaseIntroductionChancePerDay` (0.002) |
| Disaster enabled                       | 1 (on)          |
| Disaster chance (per region per day)   | 0.002           |

**Disease.** The world starts with `diseaseCount` varied diseases
(`infectivity`, `severity`, `incubation`, `duration`, `mortality`,
`immunityChance`). A disease with **no living carrier** can *enter* the
population naturally — weighted toward dense regions, as if a visitor
carried it into town. From then on it spreads through contact: the chance
is multiplied by local density (crowds are dangerous) and by close family
contact. Survivors may gain immunity. A region with ≥ 5 ill people is an
**outbreak**, recorded once per region/disease per simulation and chained to
the event that caused it.

**Disasters.** Each day, with `disasterChancePerDay`, a region may be struck
by a flood, drought, wildfire, storm or earthquake. A disaster hurts people
in its radius, damages food, and ends after its duration. Its event id is
chained forward, so a resulting **food shortage** can be traced back to the
disaster that caused it.

---

## 23.5 Phase 7 — civilizations, polities, war, infrastructure

All Phase 7-10 daily phases draw from a **separate `auxRng`** (reset each
day from `seed*37 + day*7919`), so toggling them on/off never perturbs the
Phase 1-6 core sequence.

| Rule                                   | Value (default) |
| -------------------------------------- | --------------- |
| Civilization enabled                   | 1 (on)          |
| Civilization recognition strands       | 4 of 8 signals  |
| Polity enabled                         | 1 (on)          |
| Polity recognition days                | `polityRecognitionDays` (30) |
| War enabled                            | 1 (on)          |
| War casualty rate (per day)            | `warCasualtyRatePerDay` |
| Infrastructure enabled                 | 1 (on)          |
| Infrastructure build chance (per day)  | 0.01            |
| City classification enabled            | 1 (on)          |

**Civilizations are recognised, never created.** Each day every region is
scored on the strands of society already present there: cultures,
languages, polities, groups, settlements, knowledge and infrastructure. A
region with a persistent population cluster and **4+ strands** is recognised
as a civilization (with a name drawn from the local culture). Because the
ingredients are themselves *lasting* institutions (settlements persist
`settlementPersistenceDays`, polities persist `polityRecognitionDays`),
recognition is inherently persistent too — it cannot fire on a one-day
coincidence. A civilization can **fragment** (a distant branch with its own
culture splits into a new civilization) and **collapses** when it has no
living members left — recognition is never permanent.

**Polities** are clusters of groups + settlements that stay together for
`polityRecognitionDays`. A polity has a leader (the most influential
member), a cohesion that rises and falls, an administration value, laws,
borders and a **treasury** it can tax and spend. It dissolves when it
collapses.

**War** is organised enmity: an escalated conflict between two polities
becomes a war with a name, cause, sides, territorial stakes and a daily
casualty count. Wars end when a side collapses or peace is made.

**Infrastructure** (roads, storage, wells, bridges, irrigation) is built by
settlements and polities with the means at `infrastructureBuildChancePerDay`.
Roads and bridges lower travel cost, wells raise local food capacity,
storage preserves food, irrigation boosts regrowth. **City classification**
labels settlements village/town/city/major city from real population +
infrastructure scale.

---

## 23.6 Phase 8 — culture, beliefs, class, inheritance, education, law, crime

| Rule                                   | Value (default) |
| -------------------------------------- | --------------- |
| Culture enabled                        | 1 (on)          |
| Culture transmission chance (per day)  | 0.1             |
| Belief enabled                         | 1 (on)          |
| Belief formation chance (per day)      | 0.01            |
| Belief institution cost (food/day)     | `beliefInstitutionCostPerDay` |
| Education enabled                      | 1 (on)          |
| School build chance (per day)          | 0.02            |
| Law enabled                            | 1 (on)          |
| Law development chance (per day)       | `lawDevelopmentChancePerDay` |
| Crime enabled                          | 1 (on)          |
| Crime chance (per day)                 | `crimeChancePerDay` |
| Inheritance enabled                    | 1 (on)          |
| Inheritance share                      | 0.8             |

**Culture** is detected from a cluster of people with similar behaviour and
is transmitted to children and trusted, influential neighbours
(`cultureTransmissionChancePerDay`). A distant branch that keeps its own
behaviour **diverges** into a new culture.

**Belief systems** emerge from a culture + knowledge at
`beliefFormationChancePerDay`. They carry a **real cost** — an institution
consuming `beliefInstitutionCostPerDay` food each day — and real effects
(charity to needy members, cohesion).

**Social class** is a *derived label* (underclass/worker/middle/elite)
recomputed daily from real wealth, property, education and influence. It
changes as people's lives change.

**Inheritance** passes `inheritanceShare` of wealth and property to living
children when someone dies; families whose wealth endures become
**dynasties** (with generations and a cumulative fortune).

**Education** rises through apprenticeship and teaching. **Schools** are
founded by settlements/polities with means and teachers
(`schoolBuildChancePerDay`), enrol pupils, and dissolve when abandoned.
**Laws** are adopted by polities at `lawDevelopmentChancePerDay` and have
real effects (e.g. theft penalties). **Crime** emerges from need,
opportunity and inequality: desperate people may steal from the wealthy at
`crimeChancePerDay`; victims and witnesses react.

---

## 23.7 Phase 9 — markets, money, banking, taxes, industry, science

| Rule                                   | Value (default) |
| -------------------------------------- | --------------- |
| Market enabled                         | 1 (on)          |
| Money enabled                          | 1 (on)          |
| Currency emergence (cumulative trades) | 300             |
| Banking enabled                        | 1 (on)          |
| Loan interest (per year)               | 0.1             |
| Taxation enabled                       | 1 (on)          |
| Tax rate (per year)                    | `taxRatePerYear` |
| Public spending enabled                | 1 (on)          |
| Industry enabled                       | 1 (on)          |
| Science enabled                        | 1 (on)          |
| Science discovery chance (per day)     | 0.02            |

**Markets** track supply, demand and prices per region; surplus food is
sold and hungry people buy it at the regional price. A **currency** is
minted only after a region accumulates `currencyEmergenceTrades` real
exchanges — money is earned, never assumed. Currencies have a value and a
stability that drifts with over-supply.

**Banking** lets the wealthy save, lend and earn interest
(`loanInterestPerYear`); loans are capped (8 candidates per borrower, 50
loans/day) and can **default**, transferring wealth to the lender.

**Taxes** collect `taxRatePerYear` from each polity's population into its
treasury; **public spending** turns that treasury into roads, wells and
storage that benefit everyone. **Industry** processes raw resources into
goods along chains (e.g. wood → lumber → construction).

**Science** is not knowledge and not technology: only educated, resourced
investigators advance it (`scienceDiscoveryChancePerDay`), and findings
unlock the advanced technologies — **writing, cartography, engineering,
printing, machinery** — each with a knowledge chain
(`counting → notation → geometry → mathematics → botany → mechanics`).

---

## 23.8 Phase 10 — deep history

| Rule                                   | Value (default) |
| -------------------------------------- | --------------- |
| History enabled                        | 1 (on)          |
| Snapshot interval (years)              | `historySnapshotIntervalYears` |

The world **remembers itself**. Every meaningful fact (civilizations,
polities, wars, culture, science, infrastructure, figures) is written into
a structured, typed history timeline with a day and a target id.
`eventChain` walks cause-and-effect. **Historical figures** are recorded
(influential people, rulers, scientists). A full **world snapshot** is
taken every `historySnapshotIntervalYears` years, so any point in a run's
past can be revisited. A run can be **archived** (seed + config + stats +
civilizations + wars + timeline + events) and **compared** side-by-side
with another.

---

## 24. Population

- 100 people exist at the start.
- **Births happen** via partnerships (§9). Population is therefore dynamic:
  it can grow, shrink, or boom-and-bust, depending on food, sickness, and
  the balance of births vs deaths.
- Dead people stay in the population list forever (as ancestry data); the
  day summary reports both living and total.

---

## 25. Event log

Important events are logged with a day prefix, e.g.:

```
Day 15: Agent #50 (38,46) died (health reached zero)
Day 17: Agent #151 (12,7) born to Agent #50 (38,46) and Agent #71 (39,46)
Day 17: Agent #50 and Agent #71 became partners
Day 33: Agent #12 gathered 9 wood today
Day 41: Agent #30 left for (44,38) looking for a better life
Day 52: Agent #9 traded 3 food for 2 wood with Agent #24
Day 66: A settlement formed in region 4,4 (11 people)
```

Log is capped at 2000 entries (oldest removed) to bound memory. Structured
`EventRecord`s (the machine-readable version) are capped separately and
polled by observers via a monotonic id cursor.

---

## 26. Statistics (the day summary)

Computed at the end of every day, over **living people only**:

```
Day   60 (yr 0) | alive 123/131 | born 23 | died 1 | child 22 | adult 101 | food 4044 | sick 3 | meals 44 | wood 311 | stone 97 | trades 4 | mig 12 | settle 2 | groups 5 conf 1 | lang 2 know 3 | tech 0 | ill 1 disasters 0
```

| Field         | Meaning                                        |
| ------------- | ---------------------------------------------- |
| day / year    | Current simulation date                        |
| alive 123/131 | Living / total population                      |
| born 23       | Births during today                            |
| died 1        | Deaths during today                            |
| child 22      | Living children (age < 14)                     |
| adult 101     | Living adults and elders                       |
| food 4044     | Food in the whole world                        |
| sick 3        | Living people currently sick                   |
| meals 44      | Meals eaten during today                       |
| wood 311      | Wood left in the whole world                   |
| stone 97      | Stone left in the whole world                  |
| trades 4      | Trades completed during today                  |
| mig 12        | Migrations decided during today                |
| settle 2      | Settlements currently active                   |
| groups 5      | Active groups                                 |
| conf 1        | Active (unresolved) conflicts                 |
| lang 2        | Languages ever formed                         |
| know 3        | Distinct knowledge concepts held by anyone alive |
| tech 0        | Distinct technologies held by anyone alive    |
| ill 1         | People currently ill with a disease           |
| disasters 0   | Active disasters right now                    |
| polities 0    | Active polities                               |
| civs 0        | Active civilizations                          |
| wars 0        | Active wars                                   |
| cultures 0    | Cultures ever formed                          |
| beliefs 0     | Belief systems ever formed                    |
| currencies 0  | Currencies ever minted                        |
| infra 0       | Active infrastructure pieces                  |
| dynasties 0   | Dynasties ever formed                         |
| sci 0         | Science findings ever made                    |
| figs 0        | Historical figures recorded                   |

The final summary additionally reports partners, generations, average
family size, average children per person, average relationship strength,
trades, migrations, settlement formations/dissolutions, wood/stone
remaining, groups formed/dissolved, conflicts, languages, knowledge,
technologies, outbreaks, disasters, civilizations, polities, wars,
cultures, beliefs, currencies, dynasties, science findings, figures,
history entries and world snapshots. `--inspect N` shows one person's
family tree, traits, relationships, memories, inventory, migration target,
group + trust, skills + knowledge + languages, disease/immunities, and the
Phase 7-10 fields (polity, civilization, culture, belief, class, wealth,
property, education, savings, debt, science, dynasty).

---

## 27. The complete value table

| Config key                           | Default | Effect of raising it                          |
| ------------------------------------ | ------- | --------------------------------------------- |
| `width`, `height`                    | 50, 50  | Bigger world, more space, slower encounters   |
| `waterFraction`                      | 0.15    | More obstacles / less land                    |
| `population`                         | 100     | More people, more demand                      |
| `initialFood`                        | 400     | Easier start                                  |
| `foodCapPerTile`                     | 10      | Less stockpiling                              |
| `foodRegrowthPerDay`                 | 0.08    | More renewable food                           |
| `foodPerMeal`                        | 1       | Bigger bites                                  |
| `hungerEatThreshold`                 | 50      | People eat earlier/later                      |
| `hungerReductionPerMeal`             | 25      | Each meal satisfies more                      |
| `viewRadius`                         | 4       | People find food from farther away            |
| `ticksPerDay`, `daysPerYear`         | 24, 365 | Time scale                                    |
| `hungerRatePerDay`                   | 12      | Faster starvation                             |
| `hungerSevere`                       | 70      | Hunger starts hurting earlier                 |
| `hungerMax`                          | 100     | Starvation threshold                          |
| `energyMax`                          | 100     | Energy cap                                    |
| `energyLow`                          | 20      | People rest earlier                           |
| `energyMoveCostPerDay`               | 20      | Movement more expensive                       |
| `energyRestGainPerDay`               | 60      | Resting recovers faster                       |
| `healthSevereHungerLossPerDay`       | 6       | Hunger more lethal                            |
| `healthExhaustionLossPerDay`         | 4       | Exhaustion more lethal                        |
| `healthRegenerationPerDay`           | 5       | Faster healing when coping                    |
| `sicknessProbabilityPerDay`          | 0.01    | More illness                                  |
| `sicknessHealthLossPerDay`           | 8       | Sickness more severe                          |
| `sicknessRecoveryProbabilityPerDay`  | 0.25    | Sickness lasts shorter                        |
| `oldAgeStart`                        | 65      | Old age begins earlier                        |
| `oldAgeRiskPerYear`                  | 0.08    | Old age more dangerous                        |
| `adultAge`                           | 14      | Children stay dependent longer                |
| `elderAge`                           | 50      | Adulthood ends earlier                        |
| `reproductionAge`                    | 16      | People can reproduce later                    |
| `reproductionMinHealth`              | 70      | Only healthy couples reproduce                |
| `reproductionProbabilityPerDay`      | 0.006   | More/fewer births                             |
| `relationshipInteractionRange`       | 3       | People meet from farther away                 |
| `interactionProbabilityPerDay`       | 0.8     | More daily social contact                     |
| `interactionGrowth` (greet/talk/spend/help) | 5/10/15/20 | Bonds form faster                    |
| `partnerThreshold`                   | 60      | Harder to fall in love                        |
| `relationshipDecayRate`              | 0.2     | Friendships cool faster                       |
| `familyDecayRate`                    | 0.05    | Kinship bonds cooler slower                   |
| `childFollowRange`                   | 4       | Children stay closer to / farther from parents |
| `memoryCapacity`                     | 50      | More memories per person                      |
| `memoryEffectThreshold`              | 50      | Memories protect relationships at lower/higher importance |
| `traitMutationChance`                | 0.2     | More genetic drift                           |
| `traitMutationStrength`              | 0.05    | Bigger mutations                             |
| `traitMin`, `traitMax`               | -0.5, 0.5 | Trait bounds                               |
| `traitStartSpread`                   | 0.1     | More initial trait variety                    |
| `woodAmount`                         | 500     | More wood in the world                        |
| `woodRegenPerDay`                    | 0.4     | Wood recovers faster / never                  |
| `stoneAmount`                        | 300     | More stone in the world                       |
| `stoneRegenPerDay`                   | 0       | Stone becomes renewable (default: finite)     |
| `gatheringEnabled`                   | 1       | People stop gathering entirely when 0         |
| `gatherRatePerDay`                   | 12      | Faster gathering                              |
| `gatherRange`                        | 1       | Must stand closer/farther from a node         |
| `gatherScanRange`                    | 8       | Nodes noticed from farther away               |
| `inventoryCapacityPerType`           | 30      | Bigger pockets                                |
| `foodTargetStock`                    | 10      | People store more/fewer meals                 |
| `resourceTargetStock`                | 10      | Surplus starts later / sooner                 |
| `tradeEnabled`                       | 1       | Trade off entirely when 0                     |
| `tradeRange`                         | 4       | Trade with people farther away                |
| `tradeMaxAmount`                     | 5       | Bigger exchanges                              |
| `tradeRelationshipGrowth`            | 8       | Trade deepens bonds more/faster               |
| `tradeScarcityBoost`                 | 2       | Depleted resources become more/less valuable  |
| `migrationEnabled`                   | 1       | Migration off entirely when 0                 |
| `migrationThreshold`                 | 0.40    | People need less/more dissatisfaction to move |
| `migrationSampleStep`                | 4       | Finer/coarser candidate grid                  |
| `migrationRegionSize`                | 5       | Larger/smaller scoring regions                |
| `migrationFoodWeight`                | 1.0     | Food matters more/less in where to live       |
| `migrationResourceWeight`            | 0.8     | Materials matter more/less                    |
| `migrationFamilyWeight`              | 0.5     | Staying near family matters more/less         |
| `migrationDistanceWeight`            | 0.2     | Distance discourages moving more/less         |
| `migrationCrowdingWeight`            | 0.6     | Crowded places repel more/less                |
| `settlementMinPopulation`            | 8       | Settlements need more/fewer people            |
| `settlementRegionSize`               | 8       | Larger/smaller settlement regions             |
| `settlementPersistenceDays`          | 5       | Settlements form after more/fewer days        |
| `settlementDissolutionDays`          | 5       | Settlements dissolve after more/fewer days    |
| `groupEnabled`                       | 1       | Groups off entirely when 0                    |
| `groupBondThreshold`                 | 50      | Harder/easier for a cluster to count as a group |
| `groupMinSize`                       | 5       | Groups need more/fewer people                 |
| `groupJoinThreshold` / `groupLeaveThreshold` | 40 / 25 | Easier/harder to join or leave a group |
| `groupCohesionRecomputeDays`         | 7       | Groups reassess less/more often               |
| `groupResourceShareTarget`           | 8       | More shared into the group pool               |
| `cooperationEnabled`                 | 1       | Cooperation off entirely when 0               |
| `cooperationChancePerDay`            | 0.3     | People help each other more/less              |
| `cooperationEnergyCost`              | 3       | Helping is cheaper/costlier                   |
| `cooperationTrustGrowth`             | 4       | Help builds trust faster/slower               |
| `trustDecayPerDay`                   | 0.1     | Trust fades faster/slower                     |
| `territoryEnabled`                   | 1       | Territory off entirely when 0                 |
| `territoryClaimRadius`               | 8       | Bigger/smaller claimed regions                |
| `territoryExpandChancePerDay`        | 0.15    | Strong groups expand more/less                |
| `conflictEnabled`                    | 1       | Conflicts off entirely when 0                 |
| `conflictEscalationDays`             | 14      | Conflicts escalate faster/slower             |
| `conflictResolutionChancePerDay`     | 0.2     | Conflicts end sooner/later                    |
| `conflictInjuryChancePerDay`         | 0.4     | Fighting hurts more/less                      |
| `conflictDeathChancePerDay`          | 0.05    | Fighting kills more/less                      |
| `governanceModel` (select)           | `influence` | How a group decides: consensus / majority / influence |
| `diplomacyEnabled`                   | 1       | Group relations off entirely when 0           |
| `knowledgeEnabled`                   | 1       | Knowledge off entirely when 0                 |
| `knowledgeDiscoveryChancePerDay`     | 0.1     | Concepts discovered faster/slower             |
| `knowledgeTransmissionChancePerDay`  | 0.05    | Knowledge spreads faster/slower               |
| `knowledgeTeachingChancePerDay`      | 0.2     | Teaching happens more/less                    |
| `skillGainPerDay` / `skillDecayPerDay` | 1.5 / 0.1 | Skills grow/decay faster or slower       |
| `technologyEnabled`                  | 1       | Technology off entirely when 0                |
| `languageEnabled`                    | 1       | Language off entirely when 0                  |
| `languageInteractionChancePerDay`    | 0.2     | Symbol exchange more/less common              |
| `languageDivergenceChancePerYear`    | 0.15    | Dialects split faster/slower                  |
| `languageSpreadChancePerDay`         | 0.05    | Newborns pick up language more/less           |
| `weatherEnabled` / `seasonsEnabled`  | 1       | Weather/seasons off entirely when 0           |
| `weatherRegionSize`                  | 8       | Weather is local/coarse                       |
| `diseaseEnabled`                     | 1       | Disease off entirely when 0                   |
| `diseaseTransmissionChancePerDay`    | 0.02    | Disease spreads faster/slower                 |
| `diseaseDensityFactor`               | 0.15    | Crowds matter more/less to transmission       |
| `diseaseIntroductionChancePerDay`    | 0.002   | New diseases enter the population more/less   |
| `diseaseCount`                       | 4       | The world starts with more/fewer diseases     |
| `diseaseSeverityScale`               | 1       | All diseases are more/less severe             |
| `disasterEnabled`                    | 1       | Disasters off entirely when 0                 |
| `disasterChancePerDay`               | 0.002   | Disasters strike more/less often              |
| `climateEnabled`                     | 1       | Climate off entirely when 0                   |
| `climateChangePerYear`               | 0.03    | Climate drifts faster/slower                  |
| `climateVariability`                 | 0.15    | Daily weather noise around the climate        |
| `civilizationEnabled` / `cityEnabled` | 1      | Civilizations / city labels off when 0        |
| `polityEnabled` / `polityRecognitionDays` | 1 / 30 | Polities off, or need more/fewer days     |
| `warEnabled` / `warCasualtyRatePerDay` | 1 / 0.02 | War off, or more/less lethal              |
| `infrastructureEnabled` / `infrastructureBuildChancePerDay` | 1 / 0.01 | Infrastructure off, or builds faster/slower |
| `cultureEnabled` / `cultureTransmissionChancePerDay` | 1 / 0.1 | Culture off, or spreads faster/slower  |
| `beliefEnabled` / `beliefFormationChancePerDay` / `beliefInstitutionCostPerDay` | 1 / 0.01 / 0.5 | Beliefs off, form faster/slower, cost more/less |
| `educationEnabled` / `schoolBuildChancePerDay` | 1 / 0.02 | Education off, or schools found faster/slower |
| `lawEnabled` / `lawDevelopmentChancePerDay` | 1 / 0.01 | Law off, or laws adopted faster/slower   |
| `crimeEnabled` / `crimeChancePerDay` | 1 / 0.02    | Crime off, or more/less frequent              |
| `inheritanceEnabled` / `inheritanceShare` | 1 / 0.8 | Inheritance off, or passes more/less      |
| `marketEnabled` / `moneyEnabled`     | 1       | Markets/money off entirely when 0             |
| `currencyEmergenceTrades`            | 300     | Money emerges after more/fewer trades         |
| `bankingEnabled` / `loanInterestPerYear` | 1 / 0.1 | Banking off, or loans more/less expensive |
| `taxationEnabled` / `taxRatePerYear` / `publicSpendingEnabled` | 1 / 0.05 / 1 | Taxes off, or rate changes; spending off |
| `industryEnabled`                   | 1       | Industry off entirely when 0                  |
| `scienceEnabled` / `scienceDiscoveryChancePerDay` | 1 / 0.02 | Science off, or advances faster/slower |
| `historyEnabled` / `historySnapshotIntervalYears` | 1 / 10 | History off, or snapshots more/less often |
| `seed`                               | 12345   | Determinism: same seed → same simulation      |
| `eventLogLimit`                      | 2000    | Event memory bound                            |

---

## 28. Example experiments

| Experiment                              | What you are testing                     |
| --------------------------------------- | ---------------------------------------- |
| `--seed 12345 --initial-food 500`       | Does more food help the population?      |
| `--seed 12345 --initial-food 100`       | Does famine trigger mass starvation?     |
| `--food-regrowth 0`                     | What happens without renewal? (extinction) |
| `--days 3650`                           | Does a second generation appear?         |
| `--wood 0 --stone 0`                    | No materials at all — no gathering, no trade, no settlements |
| `--wood 5000 --stone 5000`              | Resource-rich world: do settlements appear faster? |
| `--trade-enabled 0`                     | No exchange at all — how does the economy (and social bonding) differ? |
| `--migration-enabled 0`                 | A static population: no relocation at all |
| `--migration-threshold 0.9`             | Everyone is unhappy: mass migration |
| `--stone-regen 1`                       | Stone becomes renewable — does scarcity pressure disappear? |
| Two runs, same seed, one variable       | The *only* changed variable explains the difference. |
| Edit `reproductionProbabilityPerDay` to 0.02 | Does the population boom? (overshoot-and-crash) |
| Edit `traitMutationChance` to 0.5       | Does stronger genetic drift change survival? |
| `--group-min-size 10`                   | Groups need to be bigger — do settlements emerge slower? |
| `--conflict-enabled 0`                  | No war at all — how does a crowded world differ? |
| `--governance-model consensus`          | Groups that need unanimity — do they split more often? |
| `--knowledge-enabled 0`                 | No knowledge, no technology — a static world? |
| `--language-enabled 0`                  | One shared vocabulary forever — do groups still diverge? |
| `--weather-enabled 0 --seasons-enabled 0` | A world with no seasons — is the land always the same? |
| `--disease-transmission 0.2 --disease-introduction 0.01` | A contagious world — do settlements become lethal? |
| `--disaster-chance 0.02`                | A harsh world — do settlements get wiped out? |
| `--climate-change-per-year 0.2`         | Fast-changing climates — do people keep up? |
| Edit `civilizationEnabled` to 0       | No civilization labels — do people still live the same way? |
| Edit `polityRecognitionDays` to 5     | Polities form early — do they change the world faster? |
| Edit `moneyEnabled` to 0              | Barter forever — what does a moneyless economy look like? |
| Edit `currencyEmergenceTrades` to 50  | Money appears early — does exchange accelerate? |
| Edit `scienceEnabled` to 0            | No science — do advanced technologies never appear? |
| Edit `warEnabled` to 0                | No organised war — do conflicts stay local? |
| Edit `cultureEnabled` to 0            | No culture — do groups stay homogeneous? |
| Edit `historySnapshotIntervalYears` to 1 | Snapshot every year — a fine-grained time machine |

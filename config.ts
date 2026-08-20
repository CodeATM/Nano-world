/**
 * config.ts — Every tunable value of the simulation lives here.
 *
 * Rule: nothing important is hardcoded. If you want to change how the
 * world behaves, you change a value here (or pass it on the command line),
 * never by rewriting simulation logic. This is what makes experiments easy:
 *
 *   Experiment A: seed 12345, initialFood 500, population 100
 *   Experiment B: seed 12345, initialFood 200, population 100
 *
 * All time-dependent rates are expressed PER DAY and converted to per-tick
 * amounts inside the rules. This keeps the numbers readable: "people gain
 * 12 hunger per day" is easier to reason about than a per-hour constant.
 */

export interface Config {
  // ---- World -------------------------------------------------------------
  /** Grid width in cells. */
  width: number;
  /** Grid height in cells. */
  height: number;
  /** Fraction of the grid that becomes water (lakes). */
  waterFraction: number;

  // ---- Population --------------------------------------------------------
  /** How many people are born into the world at the start. */
  population: number;

  // ---- Food --------------------------------------------------------------
  /** Total units of food placed on land when the world starts. */
  initialFood: number;
  /** Maximum food a single cell can hold (prevents unlimited stockpiling). */
  foodCapPerTile: number;
  /** Probability per land cell PER DAY that 1 new food appears. */
  foodRegrowthPerDay: number;
  /** How much food is eaten in one meal (in food units). */
  foodPerMeal: number;
  /** A person eats only when hunger is at least this value. */
  hungerEatThreshold: number;
  /** How much one meal lowers hunger. */
  hungerReductionPerMeal: number;

  // ---- Material resources (Phase 3) --------------------------------------
  /** Total units of wood placed in the world at the start. */
  woodAmount: number;
  /** Total units of stone placed in the world at the start. */
  stoneAmount: number;
  /** Amount each wood node regenerates per day. */
  woodRegenPerDay: number;
  /** Amount each stone node regenerates per day. */
  stoneRegenPerDay: number;

  // ---- Gathering (Phase 3) -------------------------------------------------
  /** Master switch: people gather/harvest resources when not busy. */
  gatheringEnabled: number;
  /** Resource units a person gathers per day while working a node. */
  gatherRatePerDay: number;
  /** Manhattan distance at which a node can be gathered (0 = must stand on it). */
  gatherRange: number;
  /** How far a person scans for a resource node to gather. */
  gatherScanRange: number;
  /** Max total units of any ONE resource a person can carry. */
  inventoryCapacityPerType: number;
  /** Stored food a person keeps before they stop harvesting surplus. */
  foodTargetStock: number;
  /** Stored wood/stone a person keeps before it counts as surplus. */
  resourceTargetStock: number;

  // ---- Trade (Phase 3) ------------------------------------------------------
  /** Master switch: nearby people may exchange surplus resources. */
  tradeEnabled: number;
  /** Manhattan distance within which two people can trade. */
  tradeRange: number;
  /** Maximum units exchanged in a single trade (both directions). */
  tradeMaxAmount: number;
  /** Relationship strength gained by each side of a completed trade. */
  tradeRelationshipGrowth: number;
  /** Value multiplier when a resource is scarce in the world (scarcity). */
  tradeScarcityBoost: number;

  // ---- Migration (Phase 3) --------------------------------------------------
  /** Master switch: people may decide to move to a better location. */
  migrationEnabled: number;
  /** Location score below this makes a person consider migrating. */
  migrationThreshold: number;
  /** Coarse sampling step (cells) used when evaluating candidate spots. */
  migrationSampleStep: number;
  /** Grid size used for food/crowding density scoring. */
  migrationRegionSize: number;
  /** How much food availability counts in a location's score. */
  migrationFoodWeight: number;
  /** How much nearby resources count in a location's score. */
  migrationResourceWeight: number;
  /** How much living near family counts in a location's score. */
  migrationFamilyWeight: number;
  /** How much distance penalises a candidate destination. */
  migrationDistanceWeight: number;
  /** How much crowding penalises a candidate destination. */
  migrationCrowdingWeight: number;
  /** How much a pleasant climate counts in a location's score (Phase 6). */
  migrationClimateWeight: number;

  // ---- Settlements (Phase 3) ------------------------------------------------
  /** Living people in a region at or above this can become a settlement. */
  settlementMinPopulation: number;
  /** Grid size used when detecting settlements. */
  settlementRegionSize: number;
  /** Consecutive days a region must qualify before it becomes a settlement. */
  settlementPersistenceDays: number;
  /** Consecutive days below the minimum before a settlement dissolves. */
  settlementDissolutionDays: number;

  // ---- Perception / movement --------------------------------------------
  /** How far (Manhattan distance) a person can see food. */
  viewRadius: number;

  // ---- Time --------------------------------------------------------------
  /** How many simulation ticks make one day. 1 tick = 1 hour by default. */
  ticksPerDay: number;
  /** How many days make one year (used for aging). */
  daysPerYear: number;

  // ---- Hunger / energy / health ------------------------------------------
  /** Hunger gained per day (0 = not hungry, 100 = starving). */
  hungerRatePerDay: number;
  /** Hunger above this starts damaging health. */
  hungerSevere: number;
  /** Hunger at this value means starvation death. */
  hungerMax: number;
  /** Maximum energy a person can have. */
  energyMax: number;
  /** Energy at or below this makes a person stop and rest. */
  energyLow: number;
  /** Energy lost per day of moving. */
  energyMoveCostPerDay: number;
  /** Energy gained per day of resting. */
  energyRestGainPerDay: number;
  /** Health lost per day while hunger is severe. */
  healthSevereHungerLossPerDay: number;
  /** Health lost per day while exhausted (energy = 0). */
  healthExhaustionLossPerDay: number;
  /**
   * Health gained per day while the body is coping well: well-fed, rested,
   * not sick. Without this, every illness and scrape permanently lowers
   * health until death is unavoidable — survival becomes impossible.
   */
  healthRegenerationPerDay: number;

  // ---- Sickness -----------------------------------------------------------
  /** Chance per day a healthy person becomes sick. */
  sicknessProbabilityPerDay: number;
  /** Health lost per day while sick. */
  sicknessHealthLossPerDay: number;
  /** Chance per day a sick person recovers. */
  sicknessRecoveryProbabilityPerDay: number;

  // ---- Aging / death ------------------------------------------------------
  /** Age (years) at which the chance of dying of old age begins. */
  oldAgeStart: number;
  /** Extra yearly death probability for each year above oldAgeStart. */
  oldAgeRiskPerYear: number;

  // ---- Life stages ----------------------------------------------------------
  /** Below this age (years) a person is a child. */
  adultAge: number;
  /** At this age (years) a person becomes an elder. */
  elderAge: number;

  // ---- Reproduction ----------------------------------------------------------
  /** Youngest age at which a person can reproduce. */
  reproductionAge: number;
  /** Both parents must have health at least this to reproduce. */
  reproductionMinHealth: number;
  /** Chance per day that a healthy compatible couple has a child. */
  reproductionProbabilityPerDay: number;

  // ---- Relationships / interaction -------------------------------------------
  /** How close two people must be (Manhattan cells) to interact. */
  relationshipInteractionRange: number;
  /** Chance per day that a person initiates a social interaction. */
  interactionProbabilityPerDay: number;
  /** Relationship strength gained per interaction, by kind. */
  interactionGrowth: { greet: number; talk: number; spend_time: number; help: number };
  /** Relationship strength needed for two single people to become partners. */
  partnerThreshold: number;
  /** Strength lost per day for casual relationships (friends). */
  relationshipDecayRate: number;
  /** Strength lost per day for family relationships (parent/child/sibling/partner). */
  familyDecayRate: number;

  // ---- Children ---------------------------------------------------------------
  /** A child who is farther than this from a living parent will walk toward them. */
  childFollowRange: number;

  // ---- Memory ------------------------------------------------------------------
  /** How many memories a person can hold. Excess low-importance ones are forgotten. */
  memoryCapacity: number;
  /** A memory at or above this importance counts as "meaningful" (slows relationship decay). */
  memoryEffectThreshold: number;

  // ---- Traits ------------------------------------------------------------------
  /** Chance that any single trait mutates during inheritance. */
  traitMutationChance: number;
  /** Maximum size of a single trait mutation. */
  traitMutationStrength: number;
  /** Trait values are clamped to [traitMin, traitMax]. */
  traitMin: number;
  traitMax: number;
  /** Starting population traits are random within ±traitStartSpread. */
  traitStartSpread: number;

  // ---- Phase 4: Groups -----------------------------------------------------------
  /** Master switch: people may organise into persistent groups. */
  groupEnabled: number;
  /** Relationship strength at or above which two people count as a group bond. */
  groupBondThreshold: number;
  /** Minimum members a relationship cluster needs before it is recognised as a group. */
  groupMinSize: number;
  /** Coarse grid size used when detecting relationship clusters. */
  groupRegionSize: number;
  /** Average bond a non-member needs to be absorbed into a group. */
  groupJoinThreshold: number;
  /** Cohesion below which members consider leaving. */
  groupLeaveThreshold: number;
  /** How often group cohesion and governance are recomputed (days). */
  groupCohesionRecomputeDays: number;
  /** How many units of each resource a member keeps pooled in the group. */
  groupResourceShareTarget: number;

  // ---- Phase 4: Cooperation / trust ----------------------------------------------
  /** Master switch: group members help each other. */
  cooperationEnabled: number;
  /** Chance per day that a group member performs a cooperative act. */
  cooperationChancePerDay: number;
  /** Energy a cooperative act costs the helper. */
  cooperationEnergyCost: number;
  /** Trust gained by both sides of a successful cooperative act. */
  cooperationTrustGrowth: number;
  /** Daily decay of stored trust toward others. */
  trustDecayPerDay: number;

  // ---- Phase 4: Territory ----------------------------------------------------------
  /** Master switch: groups may claim territory around their centre. */
  territoryEnabled: number;
  /** Maximum radius (cells) of a group's claimed territory. */
  territoryClaimRadius: number;
  /** Chance per day that a healthy group expands its claim by one ring. */
  territoryExpandChancePerDay: number;

  // ---- Phase 4: Conflict -------------------------------------------------------------
  /** Master switch: group competition may escalate into conflict. */
  conflictEnabled: number;
  /** Days a pair of rivals stays at a given stage before escalating. */
  conflictEscalationDays: number;
  /** Chance per day that an active conflict is resolved peacefully. */
  conflictResolutionChancePerDay: number;
  /** Chance per day that a confrontation injures a participant. */
  conflictInjuryChancePerDay: number;
  /** Chance per day that a confrontation kills a participant. */
  conflictDeathChancePerDay: number;

  // ---- Phase 4: Governance -----------------------------------------------------------
  /** How groups make decisions: "consensus" | "majority" | "influence". */
  governanceModel: string;
  /** Master switch: groups develop relations with each other. */
  diplomacyEnabled: number;

  // ---- Phase 5: Knowledge / skills / teaching / technology ---------------------------
  /** Master switch: people can discover and hold knowledge. */
  knowledgeEnabled: number;
  /** Chance per day that a practising agent discovers a knowledge concept. */
  knowledgeDiscoveryChancePerDay: number;
  /** Chance per day that a knowledge holder teaches a nearby trusted person. */
  knowledgeTransmissionChancePerDay: number;
  /** Chance per day that an agent attempts to teach something it knows. */
  knowledgeTeachingChancePerDay: number;
  /** Skill points gained per day of practising a domain. */
  skillGainPerDay: number;
  /** Skill points lost per day of not practising a domain. */
  skillDecayPerDay: number;
  /** Master switch: technologies emerge from knowledge + skill combinations. */
  technologyEnabled: number;
  /** Chance per day that an agent who meets a technology's requirements develops it. */
  technologyDevelopChancePerDay: number;

  // ---- Phase 5: Language --------------------------------------------------------------
  /** Master switch: communication conventions can emerge and spread. */
  languageEnabled: number;
  /** Chance per day that an interacting pair aligns one communication symbol. */
  languageInteractionChancePerDay: number;
  /** Chance per year that an isolated language drifts one symbol. */
  languageDivergenceChancePerYear: number;
  /** Chance per day that an agent adopts the language of someone it interacts with. */
  languageSpreadChancePerDay: number;

  // ---- Phase 5: Economic specialization ------------------------------------------------
  /** Master switch: skills bias which activities people favour. */
  economySpecializationEnabled: number;

  // ---- Phase 6: Weather / seasons -------------------------------------------------------
  /** Master switch: the world has daily weather. */
  weatherEnabled: number;
  /** Coarse grid size for weather regions (weather is local, not global). */
  weatherRegionSize: number;
  /** Master switch: the year has a seasonal cycle. */
  seasonsEnabled: number;

  // ---- Phase 6: Disease ------------------------------------------------------------------
  /** Master switch: diseases exist and spread through contact. */
  diseaseEnabled: number;
  /** Base chance per day that an infected person infects a nearby susceptible person. */
  diseaseTransmissionChancePerDay: number;
  /** How much nearby population multiplies transmission chance. */
  diseaseDensityFactor: number;
  /** Chance per day that a disease with no living carrier enters the population
   *  (a visitor carries it into a settlement; dense regions are more likely). */
  diseaseIntroductionChancePerDay: number;
  /** How many distinct diseases the world starts with. */
  diseaseCount: number;
  /** Overall severity multiplier for all diseases (experiments). */
  diseaseSeverityScale: number;

  // ---- Phase 6: Disasters -----------------------------------------------------------------
  /** Master switch: natural disasters may strike regions. */
  disasterEnabled: number;
  /** Base chance per day that any one region is hit by a disaster. */
  disasterChancePerDay: number;

  // ---- Phase 6: Climate ---------------------------------------------------------------------
  /** Master switch: the world has slow-moving regional climate. */
  climateEnabled: number;
  /** Magnitude of the yearly climate random walk. */
  climateChangePerYear: number;
  /** Spatial/noise variability of climate. */
  climateVariability: number;

  // ---- Phase 7: Civilizations / polities / war / infrastructure ------------------------------
  /** Master switch: civilizations are recognised from lasting combinations of society. */
  civilizationEnabled: number;
  /** Master switch: political entities emerge from groups and settlements. */
  polityEnabled: number;
  /** Consecutive days a qualifying cluster must persist before it is recognised as a polity. */
  polityRecognitionDays: number;
  /** Master switch: serious conflicts between polities can become organised war. */
  warEnabled: number;
  /** Chance per day that a war claims a casualty. */
  warCasualtyRatePerDay: number;
  /** Master switch: settlements and polities build infrastructure (roads, storage, wells...). */
  infrastructureEnabled: number;
  /** Chance per day that a settlement/polity with the means builds a piece of infrastructure. */
  infrastructureBuildChancePerDay: number;
  /** Master switch: settlements are classified into village/town/city/major city from real scale. */
  cityEnabled: number;

  // ---- Phase 8: Advanced society --------------------------------------------------------------
  /** Master switch: cultures emerge from shared behaviour and are transmitted. */
  cultureEnabled: number;
  /** Chance per day that a parent passes cultural values to a child. */
  cultureTransmissionChancePerDay: number;
  /** Master switch: generic belief systems can emerge from culture + knowledge. */
  beliefEnabled: number;
  /** Chance per day that a culture develops a belief system. */
  beliefFormationChancePerDay: number;
  /** Units of food a belief institution consumes per day (its real cost). */
  beliefInstitutionCostPerDay: number;
  /** Master switch: teaching, apprenticeship and schools raise education. */
  educationEnabled: number;
  /** Chance per day that a settlement/polity with the means founds a school. */
  schoolBuildChancePerDay: number;
  /** Master switch: polities/groups develop and enforce laws. */
  lawEnabled: number;
  /** Chance per day that a polity adopts a new law. */
  lawDevelopmentChancePerDay: number;
  /** Master switch: crime can emerge from need, opportunity and inequality. */
  crimeEnabled: number;
  /** Chance per day that a desperate person commits a crime. */
  crimeChancePerDay: number;
  /** Master switch: property and wealth pass to children on death. */
  inheritanceEnabled: number;
  /** Fraction of wealth/property passed on (the rest is lost/consumed). */
  inheritanceShare: number;

  // ---- Phase 9: Economy & technology -----------------------------------------------------------
  /** Master switch: regional markets track supply, demand and prices. */
  marketEnabled: number;
  /** Master switch: a currency can emerge when exchange becomes worth it. */
  moneyEnabled: number;
  /** Cumulative trades in a market before a currency can emerge there. */
  currencyEmergenceTrades: number;
  /** Master switch: wealth can be saved, lent, and borrowed. */
  bankingEnabled: number;
  /** Yearly interest on outstanding loans. */
  loanInterestPerYear: number;
  /** Master switch: polities collect taxes from their population. */
  taxationEnabled: number;
  /** Fraction of an individual's production/wealth collected per year. */
  taxRatePerYear: number;
  /** Master switch: polities spend treasury resources on public goods. */
  publicSpendingEnabled: number;
  /** Master switch: raw resources can be processed into goods along chains. */
  industryEnabled: number;
  /** Master switch: science accumulates from investigation, distinct from knowledge/technology. */
  scienceEnabled: number;
  /** Chance per day that an educated, resourced investigator advances science. */
  scienceDiscoveryChancePerDay: number;
  /** Master switch: energy sources affect production and movement. */
  energyEnabled: number;
  /** Master switch: transport (roads, carts, boats) lowers trade/travel cost. */
  transportEnabled: number;
  /** Master switch: communication (writing, signals) widens knowledge transmission. */
  communicationEnabled: number;

  // ---- Phase 10: Deep history ----------------------------------------------------------------
  /** Master switch: the world keeps a deep historical record and snapshots. */
  historyEnabled: number;
  /** How often (years) a full world snapshot is recorded for time travel. */
  historySnapshotIntervalYears: number;

  // ---- Randomness ----------------------------------------------------------
  /** The seed. Same seed + same config = same simulation. */
  seed: number;

  // ---- Observation ---------------------------------------------------------
  /** Maximum number of event messages kept in memory. */
  eventLogLimit: number;
}

export const DEFAULT_CONFIG: Config = {
  width: 50,
  height: 50,
  waterFraction: 0.15,

  population: 100,

  initialFood: 400,
  foodCapPerTile: 10,
  foodRegrowthPerDay: 0.08,
  foodPerMeal: 1,
  hungerEatThreshold: 50.0,
  hungerReductionPerMeal: 25.0,

  woodAmount: 500,
  stoneAmount: 300,
  woodRegenPerDay: 0.4,
  stoneRegenPerDay: 0.05,

  gatheringEnabled: 1,
  gatherRatePerDay: 12,
  gatherRange: 1,
  gatherScanRange: 8,
  inventoryCapacityPerType: 30,
  foodTargetStock: 10,
  resourceTargetStock: 10,

  tradeEnabled: 1,
  tradeRange: 4,
  tradeMaxAmount: 5,
  tradeRelationshipGrowth: 8,
  tradeScarcityBoost: 2,

  migrationEnabled: 1,
  migrationThreshold: 0.4,
  migrationSampleStep: 4,
  migrationRegionSize: 5,
  migrationFoodWeight: 1.0,
  migrationResourceWeight: 0.8,
  migrationFamilyWeight: 0.5,
  migrationDistanceWeight: 0.2,
  migrationCrowdingWeight: 0.6,
  migrationClimateWeight: 0.25,

  settlementMinPopulation: 8,
  settlementRegionSize: 8,
  settlementPersistenceDays: 5,
  settlementDissolutionDays: 5,

  viewRadius: 4,

  ticksPerDay: 24,
  daysPerYear: 365,

  hungerRatePerDay: 12.0,
  hungerSevere: 70.0,
  hungerMax: 100.0,
  energyMax: 100.0,
  energyLow: 20.0,
  energyMoveCostPerDay: 20.0,
  energyRestGainPerDay: 60.0,
  healthSevereHungerLossPerDay: 6.0,
  healthExhaustionLossPerDay: 4.0,
  healthRegenerationPerDay: 5.0,

  sicknessProbabilityPerDay: 0.01,
  sicknessHealthLossPerDay: 8.0,
  sicknessRecoveryProbabilityPerDay: 0.25,

  oldAgeStart: 65.0,
  oldAgeRiskPerYear: 0.08,

  adultAge: 14,
  elderAge: 50,

  reproductionAge: 16,
  reproductionMinHealth: 70,
  reproductionProbabilityPerDay: 0.006,

  relationshipInteractionRange: 3,
  interactionProbabilityPerDay: 0.8,
  interactionGrowth: { greet: 5, talk: 10, spend_time: 15, help: 20 },
  partnerThreshold: 60,
  relationshipDecayRate: 0.2,
  familyDecayRate: 0.05,

  childFollowRange: 4,

  memoryCapacity: 50,
  memoryEffectThreshold: 50,

  traitMutationChance: 0.2,
  traitMutationStrength: 0.05,
  traitMin: -0.5,
  traitMax: 0.5,
  traitStartSpread: 0.1,

  groupEnabled: 1,
  groupBondThreshold: 50,
  groupMinSize: 5,
  groupRegionSize: 8,
  groupJoinThreshold: 40,
  groupLeaveThreshold: 25,
  groupCohesionRecomputeDays: 7,
  groupResourceShareTarget: 8,

  cooperationEnabled: 1,
  cooperationChancePerDay: 0.15,
  cooperationEnergyCost: 6,
  cooperationTrustGrowth: 6,
  trustDecayPerDay: 0.3,

  territoryEnabled: 1,
  territoryClaimRadius: 8,
  territoryExpandChancePerDay: 0.15,

  conflictEnabled: 1,
  conflictEscalationDays: 14,
  conflictResolutionChancePerDay: 0.2,
  conflictInjuryChancePerDay: 0.08,
  conflictDeathChancePerDay: 0.01,

  governanceModel: "influence",
  diplomacyEnabled: 1,

  knowledgeEnabled: 1,
  knowledgeDiscoveryChancePerDay: 0.02,
  knowledgeTransmissionChancePerDay: 0.12,
  knowledgeTeachingChancePerDay: 0.06,
  skillGainPerDay: 0.8,
  skillDecayPerDay: 0.05,
  technologyEnabled: 1,
  technologyDevelopChancePerDay: 0.03,

  languageEnabled: 1,
  languageInteractionChancePerDay: 0.15,
  languageDivergenceChancePerYear: 0.1,
  languageSpreadChancePerDay: 0.05,

  economySpecializationEnabled: 1,

  weatherEnabled: 1,
  weatherRegionSize: 8,
  seasonsEnabled: 1,

  diseaseEnabled: 1,
  diseaseTransmissionChancePerDay: 0.02,
  diseaseDensityFactor: 0.15,
  diseaseIntroductionChancePerDay: 0.002,
  diseaseCount: 4,
  diseaseSeverityScale: 1,

  disasterEnabled: 1,
  disasterChancePerDay: 0.002,

  climateEnabled: 1,
  climateChangePerYear: 0.03,
  climateVariability: 0.15,

  civilizationEnabled: 1,
  polityEnabled: 1,
  polityRecognitionDays: 30,
  warEnabled: 1,
  warCasualtyRatePerDay: 0.02,
  infrastructureEnabled: 1,
  infrastructureBuildChancePerDay: 0.01,
  cityEnabled: 1,

  cultureEnabled: 1,
  cultureTransmissionChancePerDay: 0.1,
  beliefEnabled: 1,
  beliefFormationChancePerDay: 0.01,
  beliefInstitutionCostPerDay: 0.5,
  educationEnabled: 1,
  schoolBuildChancePerDay: 0.02,
  lawEnabled: 1,
  lawDevelopmentChancePerDay: 0.01,
  crimeEnabled: 1,
  crimeChancePerDay: 0.02,
  inheritanceEnabled: 1,
  inheritanceShare: 0.8,

  marketEnabled: 1,
  moneyEnabled: 1,
  currencyEmergenceTrades: 300,
  bankingEnabled: 1,
  loanInterestPerYear: 0.1,
  taxationEnabled: 1,
  taxRatePerYear: 0.05,
  publicSpendingEnabled: 1,
  industryEnabled: 1,
  scienceEnabled: 1,
  scienceDiscoveryChancePerDay: 0.02,
  energyEnabled: 1,
  transportEnabled: 1,
  communicationEnabled: 1,

  historyEnabled: 1,
  historySnapshotIntervalYears: 10,

  seed: 12345,

  eventLogLimit: 2000,
};

/**
 * Config keys that may be changed while a simulation is already running.
 * Everything else (world size, population, seed, initial food, ...) is an
 * immutable experiment parameter: it only has meaning before the world is
 * created, so changing it mid-run requires a restart.
 */
export const RUNTIME_CONFIG_KEYS: ReadonlySet<keyof Config> = new Set([
  "foodCapPerTile",
  "foodPerMeal",
  "foodRegrowthPerDay",
  "woodRegenPerDay",
  "stoneRegenPerDay",
  "gatheringEnabled",
  "gatherRatePerDay",
  "gatherRange",
  "gatherScanRange",
  "inventoryCapacityPerType",
  "foodTargetStock",
  "resourceTargetStock",
  "tradeEnabled",
  "tradeRange",
  "tradeMaxAmount",
  "tradeRelationshipGrowth",
  "tradeScarcityBoost",
  "migrationEnabled",
  "migrationThreshold",
  "migrationFoodWeight",
  "migrationResourceWeight",
  "migrationFamilyWeight",
  "migrationDistanceWeight",
  "migrationCrowdingWeight",
  "migrationClimateWeight",
  "settlementMinPopulation",
  "settlementPersistenceDays",
  "settlementDissolutionDays",
  "hungerEatThreshold",
  "hungerReductionPerMeal",
  "viewRadius",
  "hungerRatePerDay",
  "hungerSevere",
  "energyLow",
  "energyMoveCostPerDay",
  "energyRestGainPerDay",
  "healthSevereHungerLossPerDay",
  "healthExhaustionLossPerDay",
  "healthRegenerationPerDay",
  "sicknessProbabilityPerDay",
  "sicknessHealthLossPerDay",
  "sicknessRecoveryProbabilityPerDay",
  "oldAgeStart",
  "oldAgeRiskPerYear",
  "elderAge",
  "reproductionMinHealth",
  "reproductionProbabilityPerDay",
  "interactionProbabilityPerDay",
  "partnerThreshold",
  "relationshipDecayRate",
  "familyDecayRate",
  "childFollowRange",
  "memoryCapacity",
  "memoryEffectThreshold",
  "traitMutationChance",
  "traitMutationStrength",
  // ---- Phase 4-6 runtime-tunable keys --------------------------------------
  "groupBondThreshold",
  "groupMinSize",
  "groupJoinThreshold",
  "groupLeaveThreshold",
  "groupCohesionRecomputeDays",
  "groupResourceShareTarget",
  "cooperationEnabled",
  "cooperationChancePerDay",
  "cooperationEnergyCost",
  "cooperationTrustGrowth",
  "trustDecayPerDay",
  "territoryEnabled",
  "territoryExpandChancePerDay",
  "conflictEnabled",
  "conflictEscalationDays",
  "conflictResolutionChancePerDay",
  "conflictInjuryChancePerDay",
  "conflictDeathChancePerDay",
  "diplomacyEnabled",
  "knowledgeEnabled",
  "knowledgeDiscoveryChancePerDay",
  "knowledgeTransmissionChancePerDay",
  "knowledgeTeachingChancePerDay",
  "skillGainPerDay",
  "skillDecayPerDay",
  "technologyEnabled",
  "technologyDevelopChancePerDay",
  "languageEnabled",
  "languageInteractionChancePerDay",
  "languageDivergenceChancePerYear",
  "languageSpreadChancePerDay",
  "economySpecializationEnabled",
  "weatherEnabled",
  "seasonsEnabled",
  "diseaseEnabled",
  "diseaseTransmissionChancePerDay",
  "diseaseDensityFactor",
  "diseaseIntroductionChancePerDay",
  "diseaseSeverityScale",
  "disasterEnabled",
  "disasterChancePerDay",
  "climateEnabled",
  "climateChangePerYear",
  "climateVariability",
  // ---- Phase 7-10 runtime-tunable keys --------------------------------------
  "civilizationEnabled",
  "polityEnabled",
  "polityRecognitionDays",
  "warEnabled",
  "warCasualtyRatePerDay",
  "infrastructureEnabled",
  "infrastructureBuildChancePerDay",
  "cityEnabled",
  "cultureEnabled",
  "cultureTransmissionChancePerDay",
  "beliefEnabled",
  "beliefFormationChancePerDay",
  "beliefInstitutionCostPerDay",
  "educationEnabled",
  "schoolBuildChancePerDay",
  "lawEnabled",
  "lawDevelopmentChancePerDay",
  "crimeEnabled",
  "crimeChancePerDay",
  "inheritanceEnabled",
  "inheritanceShare",
  "marketEnabled",
  "moneyEnabled",
  "currencyEmergenceTrades",
  "bankingEnabled",
  "loanInterestPerYear",
  "taxationEnabled",
  "taxRatePerYear",
  "publicSpendingEnabled",
  "industryEnabled",
  "scienceEnabled",
  "scienceDiscoveryChancePerDay",
  "energyEnabled",
  "transportEnabled",
  "communicationEnabled",
  "historyEnabled",
  "historySnapshotIntervalYears",
]);

/**
 * Builds a config from the defaults plus any overrides (used by the CLI and
 * tests). `undefined` overrides are ignored so callers can pass a partial
 * object without accidentally wiping defaults.
 */
export function makeConfig(overrides: Partial<Config> = {}): Config {
  const clean = Object.fromEntries(
    Object.entries(overrides).filter(([, value]) => value !== undefined),
  ) as Partial<Config>;
  return { ...DEFAULT_CONFIG, ...clean };
}

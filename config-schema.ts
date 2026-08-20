/**
 * config-schema.ts — The experiment configuration definition.
 *
 * The lab screen renders its form from this schema instead of a hardcoded
 * list in the UI. Every field maps to a real `Config` key the engine
 * supports; new simulation phases extend this file, and the UI picks it up
 * automatically. `scale: 100` marks fractional fields shown as percentages.
 */

import { DEFAULT_CONFIG } from "./config.ts";

export interface SchemaField {
  key: string;
  label: string;
  group: string;
  type: "number" | "percent" | "select";
  min: number;
  max: number;
  step: number;
  default: number | string;
  /** 1 = as-is, 100 = fraction stored in config, shown as percent. */
  scale: number;
  /** Can be changed while the simulation is running. */
  runtime: boolean;
  /** Only meaningful before world creation (needs a restart). */
  immutable: boolean;
  /** For `select` fields: the allowed string values. */
  options?: string[];
  description: string;
}

export interface ConfigSchema {
  groups: { key: string; label: string }[];
  fields: SchemaField[];
}

const f = (
  key: string,
  label: string,
  group: string,
  type: "number" | "percent",
  min: number,
  max: number,
  step: number,
  runtime: boolean,
  immutable: boolean,
  description: string,
  scale = 1,
): SchemaField => {
  const raw = (DEFAULT_CONFIG as unknown as Record<string, unknown>)[key] as number;
  return { key, label, group, type, min, max, step, default: raw * scale, scale, runtime, immutable, description };
};

/** Builds a string-valued select field (e.g. the governance model). */
const sel = (
  key: string,
  label: string,
  group: string,
  options: string[],
  runtime: boolean,
  immutable: boolean,
  description: string,
): SchemaField => {
  const raw = (DEFAULT_CONFIG as unknown as Record<string, unknown>)[key] as string;
  return {
    key, label, group, type: "select",
    min: 0, max: 1, step: 1,
    default: raw, scale: 1, runtime, immutable, options, description,
  };
};

export const CONFIG_SCHEMA: ConfigSchema = {
  groups: [
    { key: "population", label: "Population" },
    { key: "world", label: "World" },
    { key: "resources", label: "Resources" },
    { key: "gathering", label: "Gathering" },
    { key: "trade", label: "Trade" },
    { key: "migration", label: "Migration" },
    { key: "settlements", label: "Settlements" },
    { key: "survival", label: "Survival" },
    { key: "aging", label: "Aging" },
    { key: "reproduction", label: "Reproduction" },
    { key: "relationships", label: "Relationships" },
    { key: "genetics", label: "Genetics" },
    { key: "memory", label: "Memory" },
    { key: "simulation", label: "Simulation" },
    { key: "groups", label: "Groups" },
    { key: "cooperation", label: "Cooperation & Trust" },
    { key: "territory", label: "Territory" },
    { key: "conflict", label: "Conflict" },
    { key: "governance", label: "Governance & Diplomacy" },
    { key: "knowledge", label: "Knowledge & Technology" },
    { key: "language", label: "Language" },
    { key: "economy", label: "Economy" },
    { key: "weather", label: "Weather & Seasons" },
    { key: "disease", label: "Disease" },
    { key: "disasters", label: "Disasters" },
    { key: "climate", label: "Climate" },
    { key: "civilization", label: "Civilization" },
    { key: "polity", label: "Polities & War" },
    { key: "infrastructure", label: "Infrastructure" },
    { key: "society7", label: "Advanced Society" },
    { key: "economy7", label: "Economy & Money" },
    { key: "industry7", label: "Industry & Science" },
    { key: "history7", label: "Deep History" },
  ],
  fields: [
    // Population
    f("population", "Initial Population", "population", "number", 1, 2000, 1, false, true, "How many people start the world."),
    // World
    f("width", "World Width", "world", "number", 2, 300, 1, false, true, "Grid width in cells."),
    f("height", "World Height", "world", "number", 2, 300, 1, false, true, "Grid height in cells."),
    f("waterFraction", "Water Coverage", "world", "percent", 0, 60, 1, false, true, "Share of the grid that is water.", 100),
    // Resources
    f("initialFood", "Initial Food", "resources", "number", 0, 20000, 50, false, true, "Food units scattered at the start."),
    f("foodRegrowthPerDay", "Food Regeneration", "resources", "percent", 0, 100, 1, true, false, "Chance per land cell per day to grow 1 food.", 100),
    f("foodCapPerTile", "Food Cap per Tile", "resources", "number", 1, 100, 1, true, false, "Max food a single cell can hold."),
    f("foodPerMeal", "Food per Meal", "resources", "number", 1, 10, 1, true, false, "Food units eaten in one bite."),
    f("woodAmount", "Initial Wood", "resources", "number", 0, 100000, 50, false, true, "Total wood placed in the world at the start."),
    f("woodRegenPerDay", "Wood Regeneration", "resources", "number", 0, 10, 0.1, true, false, "How much each wood patch regrows per day."),
    f("stoneAmount", "Initial Stone", "resources", "number", 0, 100000, 50, false, true, "Total stone placed in the world at the start."),
    f("stoneRegenPerDay", "Stone Regeneration", "resources", "number", 0, 10, 0.1, true, false, "How much each stone patch regrows per day (0 = never)."),
    // Gathering
    f("gatheringEnabled", "Gathering", "gathering", "number", 0, 1, 1, true, false, "Whether people gather resources at all."),
    f("gatherRatePerDay", "Gathering Rate", "gathering", "number", 0, 100, 1, true, false, "Resource units gathered per day while working a patch."),
    f("gatherRange", "Gathering Range", "gathering", "number", 0, 5, 1, true, false, "How close a person must be to a patch to gather it."),
    f("gatherScanRange", "Gathering Scan", "gathering", "number", 1, 40, 1, true, false, "How far a person looks for a patch to gather."),
    f("inventoryCapacityPerType", "Carry Capacity", "gathering", "number", 1, 200, 1, true, false, "Max units of one resource a person can carry."),
    f("foodTargetStock", "Food Stock Target", "gathering", "number", 0, 100, 1, true, false, "Stored food a person keeps before stopping harvest."),
    f("resourceTargetStock", "Material Stock Target", "gathering", "number", 0, 100, 1, true, false, "Stored wood/stone a person keeps before it counts as surplus."),
    // Trade
    f("tradeEnabled", "Trade", "trade", "number", 0, 1, 1, true, false, "Whether nearby people may exchange resources."),
    f("tradeRange", "Trade Range", "trade", "number", 1, 30, 1, true, false, "How close two people must be to trade."),
    f("tradeMaxAmount", "Max Trade Amount", "trade", "number", 1, 100, 1, true, false, "Largest units exchanged in one trade."),
    f("tradeRelationshipGrowth", "Trade Relationship Gain", "trade", "number", 0, 50, 1, true, false, "Relationship strength gained by each trader."),
    f("tradeScarcityBoost", "Scarcity Boost", "trade", "number", 0, 10, 0.1, true, false, "How much a resource's value rises as it runs out."),
    // Migration
    f("migrationEnabled", "Migration", "migration", "number", 0, 1, 1, true, false, "Whether people may move to a better location."),
    f("migrationThreshold", "Migration Threshold", "migration", "percent", 0, 100, 1, true, false, "Location score below which people consider moving.", 100),
    f("migrationFoodWeight", "Food Weight", "migration", "number", 0, 5, 0.1, true, false, "How much food availability counts in a location."),
    f("migrationResourceWeight", "Resource Weight", "migration", "number", 0, 5, 0.1, true, false, "How much nearby materials count in a location."),
    f("migrationFamilyWeight", "Family Weight", "migration", "number", 0, 5, 0.1, true, false, "How much staying near family counts in a location."),
    f("migrationDistanceWeight", "Distance Penalty", "migration", "number", 0, 5, 0.1, true, false, "How much travelling far penalises a location."),
    f("migrationCrowdingWeight", "Crowding Penalty", "migration", "number", 0, 5, 0.1, true, false, "How much living in a crowd penalises a location."),
    // Settlements
    f("settlementMinPopulation", "Min Population", "settlements", "number", 2, 500, 1, true, false, "People a region needs before it can be a settlement."),
    f("settlementPersistenceDays", "Persistence Days", "settlements", "number", 1, 100, 1, true, false, "Consecutive days a region must stay populated to become a settlement."),
    f("settlementDissolutionDays", "Dissolution Days", "settlements", "number", 1, 100, 1, true, false, "Consecutive days below the minimum before a settlement disperses."),
    // Survival
    f("hungerRatePerDay", "Hunger Rate", "survival", "number", 0, 100, 1, true, false, "Hunger gained per day."),
    f("hungerEatThreshold", "Eat Threshold", "survival", "number", 1, 100, 1, true, false, "Hunger at which people start eating."),
    f("hungerSevere", "Severe Hunger", "survival", "number", 1, 100, 1, true, false, "Hunger at which health damage begins."),
    f("energyLow", "Low Energy", "survival", "number", 0, 100, 1, true, false, "Energy at which people rest."),
    f("energyMoveCostPerDay", "Move Energy Cost", "survival", "number", 0, 100, 1, true, false, "Energy lost per day of walking."),
    f("energyRestGainPerDay", "Rest Energy Gain", "survival", "number", 0, 200, 1, true, false, "Energy regained per day of resting."),
    f("healthRegenerationPerDay", "Health Recovery", "survival", "number", 0, 50, 1, true, false, "Health regained per day while coping."),
    f("healthSevereHungerLossPerDay", "Starvation Damage", "survival", "number", 0, 50, 1, true, false, "Health lost per day of severe hunger."),
    f("healthExhaustionLossPerDay", "Exhaustion Damage", "survival", "number", 0, 50, 1, true, false, "Health lost per day while exhausted."),
    f("sicknessProbabilityPerDay", "Disease Probability", "survival", "percent", 0, 100, 1, true, false, "Chance per day of catching an illness.", 100),
    f("sicknessHealthLossPerDay", "Disease Severity", "survival", "number", 0, 50, 1, true, false, "Health lost per day while sick."),
    f("sicknessRecoveryProbabilityPerDay", "Recovery Chance", "survival", "percent", 0, 100, 1, true, false, "Chance per day of recovering.", 100),
    // Aging
    f("adultAge", "Adult Age", "aging", "number", 1, 80, 1, false, true, "Age at which children become adults."),
    f("elderAge", "Elder Age", "aging", "number", 2, 100, 1, true, false, "Age at which adults become elders."),
    f("oldAgeStart", "Old Age Start", "aging", "number", 3, 120, 1, true, false, "Age at which natural death risk begins."),
    f("oldAgeRiskPerYear", "Old Age Risk", "aging", "percent", 0, 100, 1, true, false, "Extra yearly death chance per year past old age start.", 100),
    // Reproduction
    f("reproductionProbabilityPerDay", "Reproduction Rate", "reproduction", "percent", 0, 100, 1, true, false, "Chance per day a healthy couple has a child.", 100),
    f("reproductionAge", "Minimum Reproduction Age", "reproduction", "number", 0, 80, 1, false, true, "Youngest age a person can reproduce."),
    f("reproductionMinHealth", "Min Health to Reproduce", "reproduction", "number", 0, 100, 1, true, false, "Both parents need at least this health."),
    // Relationships
    f("relationshipInteractionRange", "Interaction Range", "relationships", "number", 1, 20, 1, false, true, "How close people must be to interact."),
    f("interactionProbabilityPerDay", "Interaction Rate", "relationships", "percent", 0, 100, 1, true, false, "Chance per day a person initiates a meeting.", 100),
    f("partnerThreshold", "Partner Threshold", "relationships", "number", 1, 100, 1, true, false, "Relationship strength needed to become partners."),
    f("relationshipDecayRate", "Friendship Decay", "relationships", "percent", 0, 100, 1, true, false, "Daily strength lost by casual relationships.", 100),
    f("familyDecayRate", "Family Decay", "relationships", "percent", 0, 100, 1, true, false, "Daily strength lost by family bonds.", 100),
    // Genetics
    f("traitMutationChance", "Mutation Chance", "genetics", "percent", 0, 100, 1, true, false, "Chance a trait mutates during inheritance.", 100),
    f("traitMutationStrength", "Mutation Strength", "genetics", "percent", 0, 100, 1, true, false, "Max size of a single trait mutation.", 100),
    f("traitStartSpread", "Initial Trait Spread", "genetics", "percent", 0, 100, 1, false, true, "Randomness of starting traits.", 100),
    // Memory
    f("memoryCapacity", "Memory Capacity", "memory", "number", 1, 500, 1, true, false, "Max memories a person keeps."),
    f("memoryEffectThreshold", "Meaningful Memory", "memory", "number", 1, 100, 1, true, false, "Memory importance that slows relationship decay."),
    // Simulation
    f("seed", "Random Seed", "simulation", "number", 0, 4294967295, 1, false, true, "Same config + same seed = same simulation."),
    // Groups
    f("groupEnabled", "Groups", "groups", "number", 0, 1, 1, false, true, "Whether people can organise into persistent groups."),
    f("groupBondThreshold", "Bond Threshold", "groups", "number", 1, 100, 1, true, false, "Relationship strength that counts as a group bond."),
    f("groupMinSize", "Min Group Size", "groups", "number", 2, 200, 1, true, false, "Members a relationship cluster needs before it becomes a group."),
    f("groupJoinThreshold", "Join Threshold", "groups", "number", 1, 100, 1, true, false, "Average bond a non-member needs to be absorbed."),
    f("groupLeaveThreshold", "Leave Threshold", "groups", "number", 1, 100, 1, true, false, "Cohesion below which members consider leaving."),
    f("groupCohesionRecomputeDays", "Cohesion Recompute", "groups", "number", 1, 100, 1, true, false, "Days between cohesion and governance recomputes."),
    f("groupResourceShareTarget", "Resource Share Target", "groups", "number", 0, 200, 1, true, false, "Units of each resource a member keeps before pooling."),
    // Cooperation & Trust
    f("cooperationEnabled", "Cooperation", "cooperation", "number", 0, 1, 1, true, false, "Whether group members help each other."),
    f("cooperationChancePerDay", "Cooperation Rate", "cooperation", "percent", 0, 100, 1, true, false, "Chance per day a member performs a cooperative act.", 100),
    f("cooperationEnergyCost", "Cooperation Cost", "cooperation", "number", 0, 100, 1, true, false, "Energy a cooperative act costs the helper."),
    f("cooperationTrustGrowth", "Trust Growth", "cooperation", "number", 0, 50, 1, true, false, "Trust gained by both sides of a successful act."),
    f("trustDecayPerDay", "Trust Decay", "cooperation", "percent", 0, 100, 1, true, false, "Daily decay of stored trust.", 100),
    // Territory
    f("territoryEnabled", "Territory", "territory", "number", 0, 1, 1, true, false, "Whether groups claim territory around their centre."),
    f("territoryClaimRadius", "Claim Radius", "territory", "number", 1, 100, 1, true, false, "Maximum radius (cells) of a group's claim."),
    f("territoryExpandChancePerDay", "Expansion Rate", "territory", "percent", 0, 100, 1, true, false, "Chance per day a strong group expands its claim.", 100),
    // Conflict
    f("conflictEnabled", "Conflict", "conflict", "number", 0, 1, 1, true, false, "Whether group competition can escalate into conflict."),
    f("conflictEscalationDays", "Escalation Days", "conflict", "number", 1, 100, 1, true, false, "Days a pair stays at a stage before escalating."),
    f("conflictResolutionChancePerDay", "Resolution Rate", "conflict", "percent", 0, 100, 1, true, false, "Chance per day a confrontation is settled peacefully.", 100),
    f("conflictInjuryChancePerDay", "Injury Rate", "conflict", "percent", 0, 100, 1, true, false, "Chance per day a confrontation injures a participant.", 100),
    f("conflictDeathChancePerDay", "Death Rate", "conflict", "percent", 0, 100, 1, true, false, "Chance per day a confrontation kills a participant.", 100),
    // Governance & Diplomacy
    sel("governanceModel", "Governance Model", "governance", ["consensus", "majority", "influence"], false, true, "How groups make collective decisions."),
    f("diplomacyEnabled", "Diplomacy", "governance", "number", 0, 1, 1, true, false, "Whether groups develop relations with each other."),
    // Knowledge & Technology
    f("knowledgeEnabled", "Knowledge", "knowledge", "number", 0, 1, 1, true, false, "Whether people can discover and hold knowledge."),
    f("knowledgeDiscoveryChancePerDay", "Discovery Rate", "knowledge", "percent", 0, 100, 1, true, false, "Chance per day a practising agent discovers a concept.", 100),
    f("knowledgeTransmissionChancePerDay", "Teaching Rate", "knowledge", "percent", 0, 100, 1, true, false, "Chance per day a knowledge holder teaches a nearby trusted person.", 100),
    f("knowledgeTeachingChancePerDay", "Teaching Attempt Rate", "knowledge", "percent", 0, 100, 1, true, false, "Chance per day an agent attempts to teach something.", 100),
    f("skillGainPerDay", "Skill Gain", "knowledge", "number", 0, 50, 1, true, false, "Skill points gained per day of practice."),
    f("skillDecayPerDay", "Skill Decay", "knowledge", "number", 0, 50, 1, true, false, "Skill points lost per day of not practising."),
    f("technologyEnabled", "Technology", "knowledge", "number", 0, 1, 1, true, false, "Whether technologies emerge from knowledge + skill."),
    f("technologyDevelopChancePerDay", "Development Rate", "knowledge", "percent", 0, 100, 1, true, false, "Chance per day an agent who qualifies develops a technology.", 100),
    // Language
    f("languageEnabled", "Language", "language", "number", 0, 1, 1, true, false, "Whether communication conventions can emerge."),
    f("languageInteractionChancePerDay", "Symbol Exchange Rate", "language", "percent", 0, 100, 1, true, false, "Chance per interaction that a symbol is aligned.", 100),
    f("languageDivergenceChancePerYear", "Divergence Rate", "language", "percent", 0, 100, 1, true, false, "Chance per year an isolated language drifts a symbol.", 100),
    f("languageSpreadChancePerDay", "Spread Rate", "language", "percent", 0, 100, 1, true, false, "Chance per day an agent adopts a language it is exposed to.", 100),
    // Economy
    f("economySpecializationEnabled", "Specialization", "economy", "number", 0, 1, 1, true, false, "Whether skills bias which activities people favour."),
    // Weather & Seasons
    f("weatherEnabled", "Weather", "weather", "number", 0, 1, 1, true, false, "Whether the world has daily local weather."),
    f("weatherRegionSize", "Weather Region Size", "weather", "number", 2, 100, 1, false, true, "Grid size of weather regions (weather is local)."),
    f("seasonsEnabled", "Seasons", "weather", "number", 0, 1, 1, true, false, "Whether the year has a seasonal cycle."),
    // Disease
    f("diseaseEnabled", "Disease", "disease", "number", 0, 1, 1, true, false, "Whether diseases exist and spread through contact."),
    f("diseaseTransmissionChancePerDay", "Transmission Rate", "disease", "percent", 0, 100, 1, true, false, "Base chance per day an infected person infects a nearby person.", 100),
    f("diseaseDensityFactor", "Density Factor", "disease", "number", 0, 10, 0.1, true, false, "How much nearby population multiplies transmission."),
    f("diseaseIntroductionChancePerDay", "Introduction Rate", "disease", "percent", 0, 100, 1, true, false, "Chance per day a disease with no carrier enters a settlement.", 100),
    f("diseaseCount", "Initial Diseases", "disease", "number", 0, 20, 1, false, true, "How many distinct diseases the world starts with."),
    f("diseaseSeverityScale", "Severity Scale", "disease", "number", 0, 10, 0.1, true, false, "Overall severity multiplier for all diseases."),
    // Disasters
    f("disasterEnabled", "Disasters", "disasters", "number", 0, 1, 1, true, false, "Whether natural disasters may strike regions."),
    f("disasterChancePerDay", "Disaster Rate", "disasters", "percent", 0, 100, 1, true, false, "Base chance per day any region is hit.", 100),
    // Climate
    f("climateEnabled", "Climate", "climate", "number", 0, 1, 1, true, false, "Whether the world has slow-moving regional climate."),
    f("climateChangePerYear", "Climate Drift", "climate", "percent", 0, 100, 1, true, false, "Magnitude of the yearly climate random walk.", 100),
    f("climateVariability", "Climate Variability", "climate", "percent", 0, 100, 1, true, false, "Daily weather noise around a region's climate.", 100),
    // Civilization
    f("civilizationEnabled", "Civilizations", "civilization", "number", 0, 1, 1, true, false, "Whether lasting civilizations are recognised from combinations of society."),
    f("cityEnabled", "City Classification", "civilization", "number", 0, 1, 1, true, false, "Whether settlements are classified into village/town/city/major city from real scale."),
    f("infrastructureEnabled", "Infrastructure", "infrastructure", "number", 0, 1, 1, true, false, "Whether settlements and polities build roads, storage, wells, bridges and irrigation."),
    f("infrastructureBuildChancePerDay", "Infrastructure Build Rate", "infrastructure", "percent", 0, 100, 1, true, false, "Chance per day a settlement/polity with the means builds infrastructure.", 100),
    // Polities & War
    f("polityEnabled", "Political Entities", "polity", "number", 0, 1, 1, true, false, "Whether political entities emerge from groups and settlements."),
    f("polityRecognitionDays", "Polity Recognition", "polity", "number", 1, 500, 1, true, false, "Consecutive days a qualifying cluster persists before becoming a polity."),
    f("warEnabled", "Organized War", "polity", "number", 0, 1, 1, true, false, "Whether serious conflicts between polities can become organised war."),
    f("warCasualtyRatePerDay", "War Casualty Rate", "polity", "percent", 0, 100, 1, true, false, "Chance per day a war claims a casualty.", 100),
    // Advanced Society
    f("cultureEnabled", "Culture", "society7", "number", 0, 1, 1, true, false, "Whether cultures emerge from shared behaviour and are transmitted."),
    f("cultureTransmissionChancePerDay", "Culture Transmission", "society7", "percent", 0, 100, 1, true, false, "Chance per day a parent passes cultural values to a child.", 100),
    f("beliefEnabled", "Belief Systems", "society7", "number", 0, 1, 1, true, false, "Whether generic belief systems emerge from culture + knowledge."),
    f("beliefFormationChancePerDay", "Belief Formation", "society7", "percent", 0, 100, 1, true, false, "Chance per day a culture develops a belief system.", 100),
    f("beliefInstitutionCostPerDay", "Belief Institution Cost", "society7", "number", 0, 50, 0.1, true, false, "Food units a belief institution consumes each day."),
    f("educationEnabled", "Education", "society7", "number", 0, 1, 1, true, false, "Whether teaching, apprenticeship and schools raise education."),
    f("schoolBuildChancePerDay", "School Build Rate", "society7", "percent", 0, 100, 1, true, false, "Chance per day a settlement/polity founds a school.", 100),
    f("lawEnabled", "Law", "society7", "number", 0, 1, 1, true, false, "Whether polities develop and enforce laws."),
    f("lawDevelopmentChancePerDay", "Law Development", "society7", "percent", 0, 100, 1, true, false, "Chance per day a polity adopts a new law.", 100),
    f("crimeEnabled", "Crime", "society7", "number", 0, 1, 1, true, false, "Whether crime can emerge from need, opportunity and inequality."),
    f("crimeChancePerDay", "Crime Rate", "society7", "percent", 0, 100, 1, true, false, "Chance per day a desperate person commits a crime.", 100),
    f("inheritanceEnabled", "Inheritance", "society7", "number", 0, 1, 1, true, false, "Whether property and wealth pass to children on death."),
    f("inheritanceShare", "Inheritance Share", "society7", "percent", 0, 100, 1, true, false, "Fraction of wealth/property passed on when someone dies.", 100),
    // Economy & Money
    f("marketEnabled", "Markets", "economy7", "number", 0, 1, 1, true, false, "Whether regional markets track supply, demand and prices."),
    f("moneyEnabled", "Money", "economy7", "number", 0, 1, 1, true, false, "Whether a currency can emerge when exchange becomes worth it."),
    f("currencyEmergenceTrades", "Currency Emergence", "economy7", "number", 0, 100000, 50, true, false, "Cumulative trades in a market before a currency can emerge there."),
    f("bankingEnabled", "Banking", "economy7", "number", 0, 1, 1, true, false, "Whether wealth can be saved, lent and borrowed."),
    f("loanInterestPerYear", "Loan Interest", "economy7", "percent", 0, 200, 1, true, false, "Yearly interest on outstanding loans.", 100),
    f("taxationEnabled", "Taxation", "economy7", "number", 0, 1, 1, true, false, "Whether polities collect taxes from their population."),
    f("taxRatePerYear", "Tax Rate", "economy7", "percent", 0, 100, 1, true, false, "Fraction of individual production/wealth collected per year.", 100),
    f("publicSpendingEnabled", "Public Spending", "economy7", "number", 0, 1, 1, true, false, "Whether polities spend treasury resources on public goods."),
    // Industry & Science
    f("industryEnabled", "Industry", "industry7", "number", 0, 1, 1, true, false, "Whether raw resources can be processed into goods along chains."),
    f("scienceEnabled", "Science", "industry7", "number", 0, 1, 1, true, false, "Whether science accumulates from investigation, distinct from knowledge/technology."),
    f("scienceDiscoveryChancePerDay", "Science Discovery Rate", "industry7", "percent", 0, 100, 1, true, false, "Chance per day an educated, resourced investigator advances science.", 100),
    f("energyEnabled", "Energy", "industry7", "number", 0, 1, 1, true, false, "Whether energy sources affect production and movement."),
    f("transportEnabled", "Transport", "industry7", "number", 0, 1, 1, true, false, "Whether roads, carts and boats lower trade and travel cost."),
    f("communicationEnabled", "Communication", "industry7", "number", 0, 1, 1, true, false, "Whether writing and signals widen knowledge transmission."),
    // Deep History
    f("historyEnabled", "History", "history7", "number", 0, 1, 1, true, false, "Whether the world keeps a deep historical record and snapshots."),
    f("historySnapshotIntervalYears", "Snapshot Interval", "history7", "number", 1, 500, 1, true, false, "How often (years) a full world snapshot is recorded for time travel."),
  ],
};

export function schemaForClient(): ConfigSchema {
  return CONFIG_SCHEMA;
}

/** Scales a client value into the config's unit (percent -> fraction). */
export function toConfigValue(field: SchemaField, clientValue: number | string): number | string {
  if (field.type === "select") return clientValue;
  return (clientValue as number) / field.scale;
}

/** Scales a config value into the client unit (fraction -> percent). */
export function toClientValue(field: SchemaField, configValue: number | string): number | string {
  if (field.type === "select") return configValue;
  return (configValue as number) * field.scale;
}
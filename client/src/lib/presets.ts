/**
 * presets.ts — Experiment presets (the same tuned configurations as V1).
 */

export interface Preset {
  label: string;
  description: string;
  overrides: Record<string, number | string>;
}

export const PRESETS: Record<string, Preset> = {
  classic: {
    label: "Classic",
    description: "The default balanced world.",
    overrides: {},
  },
  tiny: {
    label: "Tiny",
    description: "A small world, fast to watch.",
    overrides: { width: 30, height: 30, population: 40, initialFood: 150 },
  },
  booming: {
    label: "Booming",
    description: "Abundant food, high reproduction.",
    overrides: {
      population: 150,
      initialFood: 800,
      foodRegrowthPerDay: 0.15,
      reproductionProbabilityPerDay: 0.012,
    },
  },
  harsh: {
    label: "Harsh",
    description: "Scarce food, low fertility, tough living.",
    overrides: {
      initialFood: 150,
      foodRegrowthPerDay: 0.02,
      reproductionProbabilityPerDay: 0.002,
      hungerRatePerDay: 18,
    },
  },
  dense: {
    label: "Dense",
    description: "A crowded small map.",
    overrides: { width: 40, height: 40, population: 200, initialFood: 400 },
  },
  civilized: {
    label: "Civilized",
    description: "Civilizations, polities, infrastructure and law.",
    overrides: {
      population: 150,
      initialFood: 900,
      foodRegrowthPerDay: 0.12,
      reproductionProbabilityPerDay: 0.009,
      migrationRegionSize: 16,
      civilizationEnabled: 1,
      cityEnabled: 1,
      infrastructureEnabled: 1,
      infrastructureBuildChancePerDay: 0.02,
      warEnabled: 1,
      cultureEnabled: 1,
      cultureTransmissionChancePerDay: 0.15,
      beliefEnabled: 1,
      beliefFormationChancePerDay: 0.02,
      educationEnabled: 1,
      lawEnabled: 1,
      schoolBuildChancePerDay: 0.02,
      inheritanceEnabled: 1,
      taxationEnabled: 1,
      publicSpendingEnabled: 1,
    },
  },
  mercantile: {
    label: "Mercantile",
    description: "Markets, money, banking and trade.",
    overrides: {
      population: 150,
      initialFood: 900,
      foodRegrowthPerDay: 0.12,
      migrationRegionSize: 16,
      marketEnabled: 1,
      moneyEnabled: 1,
      currencyEmergenceTrades: 150,
      bankingEnabled: 1,
      inheritanceEnabled: 1,
      taxationEnabled: 1,
      educationEnabled: 1,
    },
  },
  scientific: {
    label: "Scientific",
    description: "Science, education and civilization.",
    overrides: {
      population: 160,
      initialFood: 1000,
      foodRegrowthPerDay: 0.12,
      migrationRegionSize: 16,
      scienceEnabled: 1,
      scienceDiscoveryChancePerDay: 0.01,
      educationEnabled: 1,
      lawEnabled: 1,
      schoolBuildChancePerDay: 0.02,
      infrastructureEnabled: 1,
      infrastructureBuildChancePerDay: 0.02,
      civilizationEnabled: 1,
      cityEnabled: 1,
      cultureEnabled: 1,
    },
  },
};

export const PRESET_ORDER = ["classic", "tiny", "booming", "harsh", "dense", "civilized", "mercantile", "scientific"];
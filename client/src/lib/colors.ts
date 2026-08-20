/**
 * colors.ts — The visual language for the world and its systems.
 *
 * A deliberate, readable palette on the dark "map" background. System colors
 * are keyed by the numeric codes the server sends (agent states, conflict
 * stages, disaster types, weather types, infrastructure types).
 */

export const AGENT_COLORS = [
  "rgba(120,120,130,0.35)", // 0 dead
  "#6fcf97", // 1 wander
  "#f2a35c", // 2 seekFood
  "#ffe066", // 3 eat
  "#59b0e8", // 4 rest
  "#e5a6ff", // 5 followParent
  "#8ed6a8", // 6 withFamily
  "#c47a3f", // 7 gather
  "#7fd4ff", // 8 travel
  "#ff9f9f", // 9 trade
] as const;

export const AGENT_STATE_LABELS = [
  "Dead",
  "Wandering",
  "Searching for food",
  "Eating",
  "Resting",
  "Following parent",
  "With family",
  "Gathering",
  "Travelling",
  "Trading",
] as const;

export const CONFLICT_COLORS = [
  "#b8b8c4", // tension
  "#ffd65a", // dispute
  "#f2a35c", // threat
  "#ff5b5b", // confrontation
] as const;

export const CONFLICT_LABELS = ["Tension", "Dispute", "Threat", "Confrontation"] as const;

export const DISASTER_COLORS = [
  "#4aa3e8", // flood
  "#c98a3d", // drought
  "#ff6b3d", // wildfire
  "#9b7bff", // storm
  "#8a8a95", // earthquake
] as const;

export const DISASTER_LABELS = ["Flood", "Drought", "Wildfire", "Storm", "Earthquake"] as const;

export const WEATHER_FILLS: Record<number, string | null> = {
  0: null, // clear
  1: "rgba(160,170,185,0.18)",
  2: "rgba(90,150,220,0.30)",
  3: "rgba(70,80,170,0.42)",
  4: "rgba(255,140,60,0.26)",
  5: "rgba(180,210,245,0.36)",
};

export const WEATHER_LABELS: Record<number, string> = {
  0: "Clear",
  1: "Cloudy",
  2: "Rain",
  3: "Storm",
  4: "Heat",
  5: "Cold",
};

export const INFRASTRUCTURE_COLORS = [
  "#c9a25a", // road
  "#c77d5a", // storage
  "#5a9bc9", // well
  "#8a7d5a", // bridge
  "#5ac977", // irrigation
] as const;

export const INFRASTRUCTURE_LABELS = ["Road", "Storage", "Well", "Bridge", "Irrigation"] as const;

/** Rotating palettes for groups / cultures / polities / civilizations. */
export const GROUP_PALETTE = ["#e5a6ff", "#7fd4ff", "#6fcf97", "#f2a35c", "#ffd65a", "#ff9f9f", "#9b7bff"];
export const CULTURE_PALETTE = ["#b48dff", "#4ad0ff", "#7bff9e", "#ffb86c", "#ff7a8a", "#ffe36e", "#9dffb0", "#ff9ec8"];
export const POLITY_PALETTE = ["#7fd4ff", "#ffb86c", "#9b7bff", "#6fcf97", "#ff7a8a"];
export const CIVILIZATION_PALETTE = ["#ffd65a", "#4ad0ff", "#ff9e6b", "#9dffb0", "#e5a6ff"];

// ---- Natural world palette (kept separate from UI accent colors) -------------
//
// The world should read as earth/water/vegetation/stone, not as a UI palette.
// These are the base tones the terrain renderer modulates with elevation,
// food density (vegetation), coastline, water depth and resource patches.

export const WORLD = {
  waterShallow: "#6fa3bd",
  water: "#3e7ea3",
  waterDeep: "#1d496b",

  sand: "#c9b078",
  plain: "#8a8f58",
  grassland: "#5f7f46",
  forest: "#40642f",
  forestDeep: "#2f4a24",
  rock: "#6e6a5c",
  snow: "#e6ebef",
  earth: "#6a5742",

  road: "#9c8358",
  building: "#cdb891",
  buildingRoof: "#a98658",
  plaza: "#b8a077",
} as const;

/** Builds an rgb() string from parts, each 0..255. */
export function rgb(r: number, g: number, b: number): string {
  return `rgb(${Math.round(r)},${Math.round(g)},${Math.round(b)})`;
}

/** Lightens (amt > 0) or darkens (amt < 0) a base tone, all channels clamped. */
export function shade(rgb: [number, number, number], amt: number): [number, number, number] {
  return [
    Math.max(0, Math.min(255, rgb[0] + amt)),
    Math.max(0, Math.min(255, rgb[1] + amt)),
    Math.max(0, Math.min(255, rgb[2] + amt)),
  ];
}

export function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(alpha * 255)
    .toString(16)
    .padStart(2, "0");
  return `${hex}${a}`;
}

/** A stable color for any numeric id, cycling a palette. */
export function paletteColor(palette: readonly string[], id: number): string {
  return palette[id % palette.length]!;
}
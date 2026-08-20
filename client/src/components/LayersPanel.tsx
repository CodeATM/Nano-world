import { motion } from "framer-motion";
import { useUI, type LayerKey } from "../state/uiStore.ts";
import { Panel, SectionLabel } from "./ui.tsx";
import {
  AGENT_COLORS,
  CONFLICT_COLORS,
  CONFLICT_LABELS,
  DISASTER_COLORS,
  DISASTER_LABELS,
  INFRASTRUCTURE_COLORS,
  INFRASTRUCTURE_LABELS,
  WEATHER_LABELS,
} from "../lib/colors.ts";

const LAYER_META: { key: LayerKey; label: string; legend: { label: string; color: string }[] }[] = [
  {
    key: "agents",
    label: "People",
    legend: [
      { label: "Wandering", color: AGENT_COLORS[1]! },
      { label: "Eating", color: AGENT_COLORS[3]! },
      { label: "Resting", color: AGENT_COLORS[4]! },
      { label: "Sick", color: "#ff6b6b" },
      { label: "Travelling", color: AGENT_COLORS[8]! },
    ],
  },
  {
    key: "settlements",
    label: "Settlements",
    legend: [{ label: "Village → City", color: "#fff3d6" }],
  },
  {
    key: "groups",
    label: "Groups",
    legend: [{ label: "Territory", color: "#e5a6ff" }],
  },
  {
    key: "conflicts",
    label: "Conflicts",
    legend: CONFLICT_LABELS.map((label, i) => ({ label, color: CONFLICT_COLORS[i]! })),
  },
  {
    key: "cultures",
    label: "Cultures",
    legend: [{ label: "Cultural halo", color: "#b48dff" }],
  },
  {
    key: "polities",
    label: "Polities",
    legend: [{ label: "Political entities", color: "#7fd4ff" }],
  },
  {
    key: "civilizations",
    label: "Civilizations",
    legend: [{ label: "Civilization", color: "#ffd65a" }],
  },
  {
    key: "wars",
    label: "Wars",
    legend: [{ label: "Active war", color: "#ff5b5b" }],
  },
  {
    key: "infrastructure",
    label: "Infrastructure",
    legend: INFRASTRUCTURE_LABELS.map((label, i) => ({ label, color: INFRASTRUCTURE_COLORS[i]! })),
  },
  {
    key: "resources",
    label: "Resources",
    legend: [
      { label: "Wood", color: "#7a9c6d" },
      { label: "Stone", color: "#9aa3ad" },
    ],
  },
  {
    key: "weather",
    label: "Weather",
    legend: Object.entries(WEATHER_LABELS).map(([code, label]) => ({
      label,
      color: code === "0" ? "#666" : "#5a96dc",
    })),
  },
  {
    key: "disasters",
    label: "Disasters",
    legend: DISASTER_LABELS.map((label, i) => ({ label, color: DISASTER_COLORS[i]! })),
  },
  {
    key: "drought",
    label: "Drought",
    legend: [{ label: "Regrowing land", color: "#8c6028" }],
  },
  {
    key: "food",
    label: "Food cover",
    legend: [{ label: "Lushness", color: "#3f6c48" }],
  },
];

export function LayersPanel() {
  const layers = useUI((s) => s.layers);
  const toggleLayer = useUI((s) => s.toggleLayer);
  const togglePanel = useUI((s) => s.togglePanel);

  return (
    <motion.div
      initial={{ x: -16, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: -16, opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="pointer-events-auto absolute bottom-20 left-16 z-30"
    >
      <Panel title="World layers" onClose={() => togglePanel("layers")} className="max-h-[60vh] w-64">
        <div className="scroll-thin flex-1 overflow-y-auto p-2">
          {LAYER_META.map((meta) => {
            const on = layers[meta.key];
            return (
              <div key={meta.key}>
                <button
                  onClick={() => toggleLayer(meta.key)}
                  className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left transition-colors hover:bg-white/5"
                >
                  <span className="flex items-center gap-2 text-sm text-text-mid">
                    <span
                      className="inline-block size-3 rounded border border-white/10"
                      style={{ background: on ? meta.legend[0]?.color ?? "#888" : "transparent" }}
                    />
                    {meta.label}
                  </span>
                  <span
                    className="relative inline-flex h-4 w-7 items-center rounded-full transition-colors"
                    style={{ background: on ? "rgba(240,178,90,0.5)" : "rgba(148,163,184,0.2)" }}
                  >
                    <span
                      className="absolute size-3 rounded-full bg-white shadow transition-all"
                      style={{ left: on ? 14 : 2 }}
                    />
                  </span>
                </button>
                {on && (
                  <div className="mb-1 ml-2 grid grid-cols-2 gap-x-3 gap-y-1 border-l border-edge pl-2">
                    {meta.legend.map((l) => (
                      <div key={l.label} className="flex items-center gap-1.5 text-[10px] text-text-low">
                        <span className="size-2 shrink-0 rounded-sm" style={{ background: l.color }} />
                        {l.label}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Panel>
    </motion.div>
  );
}

export function LayerHint() {
  const layers = useUI((s) => s.layers);
  const anyOverlay = (
    ["groups", "conflicts", "cultures", "polities", "civilizations", "wars", "infrastructure", "weather", "disasters", "drought"] as LayerKey[]
  ).some((k) => layers[k]);
  if (!anyOverlay) return null;
  return (
    <div className="pointer-events-none absolute top-16 right-3 z-10 hidden md:block">
      <SectionLabel>Overlays active — use the layer button to toggle</SectionLabel>
    </div>
  );
}
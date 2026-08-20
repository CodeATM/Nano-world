import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { useUI } from "../state/uiStore.ts";
import { useResults } from "../hooks/useQueries.ts";
import { Panel } from "./ui.tsx";
import { formatNumber } from "../lib/format.ts";

const METRICS: { key: string; label: string; color: string }[] = [
  { key: "population", label: "Population", color: "#f0b25a" },
  { key: "food", label: "Food", color: "#6fcf97" },
  { key: "knowledge", label: "Knowledge", color: "#9dffb0" },
  { key: "groups", label: "Groups", color: "#e5a6ff" },
  { key: "conflictCount", label: "Conflicts", color: "#ff6b6b" },
  { key: "civilizations", label: "Civilizations", color: "#ffd65a" },
  { key: "wars", label: "Wars", color: "#ff5b5b" },
];

/**
 * TimelinePanel — a small multi-series line chart over the day log. Pulls the
 * same downsampled timeline the results chart uses, drawn with plain SVG so
 * no heavy charting library is needed.
 */
export function TimelinePanel({ experimentId }: { experimentId: string | null }) {
  const panels = useUI((s) => s.panels);
  const togglePanel = useUI((s) => s.togglePanel);
  const [series, setSeries] = useState("population");
  const { data } = useResults(experimentId);

  if (!panels.timeline) return null;
  const timeline = data?.timeline ?? [];
  const chosen = METRICS.find((m) => m.key === series) ?? METRICS[0]!;

  const points = useMemo(() => {
    if (timeline.length < 2) return [];
    const values = timeline.map((entry) => entry[series as keyof typeof entry] as number);
    const max = Math.max(...values, 1);
    const w = 240;
    const h = 64;
    return timeline.map((_, i) => {
      const x = (i / (timeline.length - 1)) * w;
      const y = h - (values[i]! / max) * (h - 4) - 2;
      return { x, y };
    });
  }, [timeline, series]);

  const path = points.length ? points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ") : "";

  return (
    <motion.div
      initial={{ y: 24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: 24, opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="pointer-events-auto relative w-80 sm:block"
    >
      <Panel title="Timeline" onClose={() => togglePanel("timeline")}>
        <div className="flex flex-wrap gap-1 p-2">
          {METRICS.map((m) => (
            <button
              key={m.key}
              onClick={() => setSeries(m.key)}
              className={`rounded-full px-2 py-0.5 text-[10px] transition-colors ${
                series === m.key ? "bg-accent/20 text-accent" : "text-text-low hover:bg-white/6"
              }`}
              style={series === m.key ? undefined : { borderLeft: `2px solid ${m.color}` }}
            >
              {m.label}
            </button>
          ))}
        </div>
        <div className="px-3 pb-3">
          {timeline.length === 0 && <p className="py-6 text-center text-xs text-text-low">No history yet.</p>}
          {timeline.length >= 2 && (
            <>
              <svg width="100%" height="70" viewBox="0 0 240 64" preserveAspectRatio="none" className="block">
                <path d={path} fill="none" stroke={chosen.color} strokeWidth="1.5" strokeLinejoin="round" />
                <circle
                  cx={points[points.length - 1]!.x}
                  cy={points[points.length - 1]!.y}
                  r="2.5"
                  fill={chosen.color}
                />
              </svg>
              <div className="mt-1 flex items-center justify-between text-[10px] text-text-low">
                <span>Day {timeline[0]!.day}</span>
                <span className="font-mono text-text-mid">{formatNumber(timeline[timeline.length - 1]![series as keyof typeof timeline[0]] as number)}</span>
                <span>Day {timeline[timeline.length - 1]!.day}</span>
              </div>
            </>
          )}
        </div>
      </Panel>
    </motion.div>
  );
}
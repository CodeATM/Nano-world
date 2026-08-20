import { motion } from "framer-motion";
import { ChevronDown, ChevronUp } from "lucide-react";
import { useMemo, useState } from "react";
import { useUI } from "../state/uiStore.ts";
import type { PollFrame } from "../hooks/useSnapshotPoll.ts";
import type { EventType } from "../lib/types.ts";
import { Panel } from "./ui.tsx";

const EVENT_COLOR: Record<string, string> = {
  birth: "#6fcf97",
  death: "#ff6b6b",
  partnership: "#e5a6ff",
  sick: "#ffd65a",
  disease_outbreak: "#ff5b5b",
  trade_completed: "#7fd4ff",
  settlement_detected: "#fff3d6",
  group_formed: "#e5a6ff",
  conflict_started: "#f2a35c",
  conflict_casualty: "#ff5b5b",
  knowledge_discovered: "#9dffb0",
  technology_developed: "#9dffb0",
  language_formed: "#4ad0ff",
  disaster_started: "#ff6b3d",
  flood_started: "#4aa3e8",
  drought_started: "#c98a3d",
  wildfire_started: "#ff6b3d",
  storm_started: "#9b7bff",
  earthquake_started: "#8a8a95",
  polity_formed: "#7fd4ff",
  civilization_founded: "#ffd65a",
  war_started: "#ff5b5b",
  culture_founded: "#b48dff",
  belief_formed: "#9b7bff",
  science_finding: "#ffe36e",
  currency_minted: "#6fcf97",
  dynasty_founded: "#ff9e6b",
};

function eventColor(type: EventType): string {
  const direct = EVENT_COLOR[type];
  if (direct) return direct;
  // fallbacks by prefix group
  if (type.startsWith("conflict")) return "#f2a35c";
  if (type.startsWith("war")) return "#ff5b5b";
  if (type.startsWith("polity") || type.startsWith("civilization")) return "#7fd4ff";
  if (type.startsWith("group")) return "#e5a6ff";
  if (type.startsWith("disease")) return "#ffd65a";
  if (type.startsWith("knowledge") || type.startsWith("technology") || type.startsWith("science")) return "#9dffb0";
  if (type.startsWith("resource")) return "#c47a3f";
  return "#a3adc2";
}

function eventLabel(type: EventType): string {
  return type.replaceAll("_", " ");
}

/**
 * EventsFeed — a compact, toggleable list of the world's latest events with
 * color-coded type badges, drawn from the server's event cursor.
 */
export function EventsFeed({ frame }: { frame: PollFrame }) {
  const panels = useUI((s) => s.panels);
  const togglePanel = useUI((s) => s.togglePanel);
  const [collapsed, setCollapsed] = useState(false);

  const events = useMemo(() => {
    const list = frame.events;
    return list.slice(-30).reverse();
  }, [frame.events]);

  if (!panels.events) return null;

  return (
    <motion.div
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 24, opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="pointer-events-auto relative hidden w-72 sm:block"
    >
      <Panel
        title="World events"
        onClose={() => togglePanel("events")}
        className="max-h-[40vh]"
      >
        <button
          onClick={() => setCollapsed((c) => !c)}
          className="flex w-full items-center justify-center border-b border-edge py-1 text-text-low hover:text-text-mid"
          aria-label={collapsed ? "Expand events" : "Collapse events"}
        >
          {collapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {!collapsed && (
          <div className="scroll-thin flex-1 overflow-y-auto p-2">
            {events.length === 0 && (
              <p className="py-6 text-center text-xs text-text-low">Waiting for the world to happen…</p>
            )}
            {events.map((e) => (
              <div key={e.id} className="flex items-start gap-2 rounded-md px-1.5 py-1 hover:bg-white/4">
                <span
                  className="mt-1 size-1.5 shrink-0 rounded-full"
                  style={{ background: eventColor(e.type) }}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[9px] text-text-low/70">D{e.day}</span>
                    <span className="truncate text-[10px] font-medium tracking-wide text-text-low uppercase">
                      {eventLabel(e.type)}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-text-mid">{e.message}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </motion.div>
  );
}
import { motion } from "framer-motion";
import { X } from "lucide-react";
import { useUI, type SelectionKind } from "../state/uiStore.ts";
import type { PollFrame } from "../hooks/useSnapshotPoll.ts";
import { useAgentDetail } from "../hooks/useQueries.ts";
import { Divider, SectionLabel, Spinner, Stat } from "./ui.tsx";
import {
  CONFLICT_LABELS,
} from "../lib/colors.ts";
import { formatNumber } from "../lib/format.ts";
import type { ReactNode } from "react";

/**
 * EntityInspector — right-side contextual panel. Shows real simulation data
 * for whatever is selected: a person (via /agent/:id), a settlement, group,
 * conflict, polity, civilization, war or culture (from the live snapshot).
 */
export function EntityInspector({ frame }: { frame: PollFrame }) {
  const selection = useUI((s) => s.selection);
  const panels = useUI((s) => s.panels);
  const togglePanel = useUI((s) => s.togglePanel);

  if (!selection || !panels.inspector) return null;

  return (
    <motion.aside
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 24, opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="pointer-events-auto relative w-72 overflow-hidden rounded-xl border border-edge bg-panel/95 shadow-2xl shadow-black/50 backdrop-blur max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:w-full max-md:max-h-[70vh] max-md:rounded-b-none max-md:rounded-t-2xl max-md:border-b-0 max-md:border-x-0"
    >
      <div className="flex items-center justify-between border-b border-edge px-3 py-2">
        <span className="text-xs font-semibold tracking-wide text-text-mid uppercase">
          {selection.kind} #{selection.id}
        </span>
        <button
          onClick={() => {
            togglePanel("inspector");
            useUI.getState().setSelection(null);
          }}
          className="rounded p-0.5 text-text-low hover:bg-white/8 hover:text-text-hi"
          aria-label="Close inspector"
        >
          <X size={14} />
        </button>
      </div>
      <div className="scroll-thin max-h-[70vh] overflow-y-auto p-3">
        {selection.kind === "agent" && <AgentInspector experimentId={frame.experiment?.id ?? null} agentId={selection.id} />}
        {selection.kind !== "agent" && (
          <EntityFromSnapshot kind={selection.kind} id={selection.id} x={selection.x} y={selection.y} frame={frame} />
        )}
      </div>
    </motion.aside>
  );
}

function AgentInspector({ experimentId, agentId }: { experimentId: string | null; agentId: number }) {
  const { data, isLoading, error } = useAgentDetail(experimentId, agentId);
  if (isLoading || !data)
    return (
      <div className="flex items-center gap-2 py-6 text-text-mid">
        <Spinner /> Loading agent…
      </div>
    );
  if (error) return <div className="py-6 text-danger">{(error as Error).message}</div>;
  const a = data.agent;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <SectionLabel>Identity</SectionLabel>
        <span className={`font-mono text-xs ${a.alive ? "text-teal" : "text-danger"}`}>
          {a.alive ? "Alive" : "Dead"}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Age" value={a.age} />
        <Stat label="Sex" value={a.sex} />
        <Stat label="Gen" value={a.generation} />
        <Stat label="Health" value={Math.round(a.health)} />
        <Stat label="Hunger" value={Math.round(a.hunger)} />
        <Stat label="Energy" value={Math.round(a.energy)} />
      </div>

      <Divider />
      <SectionLabel>Status</SectionLabel>
      <p className="text-sm text-text-hi">{a.status}</p>
      {a.sick && <p className="text-xs text-danger">Sick{!a.disease ? "" : ` — ${a.disease.name}`}</p>}
      {a.disease && (
        <div className="text-xs text-text-mid">
          <span className="text-danger">{a.disease.name}</span> · severity {a.disease.severity} · mortality{" "}
          {a.disease.mortality}%
        </div>
      )}

      {(a.polity || a.civilization || a.culture || a.belief) && (
        <>
          <Divider />
          <SectionLabel>Society</SectionLabel>
          <div className="flex flex-col gap-1 text-xs">
            {a.polity && <SocietyRow label="Polity" value={a.polity.name} />}
            {a.civilization && <SocietyRow label="Civilization" value={a.civilization.name} />}
            {a.culture && <SocietyRow label="Culture" value={a.culture.name} />}
            {a.belief && <SocietyRow label="Belief" value={a.belief.name} />}
            {a.socialClass && <SocietyRow label="Class" value={a.socialClass} />}
          </div>
        </>
      )}

      {(a.wealth || a.property || a.savings || a.education) && (
        <>
          <Divider />
          <SectionLabel>Wealth & Learning</SectionLabel>
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Wealth" value={a.wealth} />
            <Stat label="Property" value={a.property} />
            <Stat label="Savings" value={a.savings} />
            <Stat label="Education" value={a.education} />
          </div>
          {a.debt > 0 && <p className="text-xs text-danger">Debt {a.debt}</p>}
        </>
      )}

      {a.inventory.length > 0 && (
        <>
          <Divider />
          <SectionLabel>Carrying</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            {a.inventory.map((item) => (
              <span key={item.type} className="rounded-full bg-panel-soft px-2 py-0.5 text-[11px] text-text-mid">
                {item.type} ×{item.quantity}
              </span>
            ))}
          </div>
        </>
      )}

      {a.skills.length > 0 && (
        <>
          <Divider />
          <SectionLabel>Skills</SectionLabel>
          <div className="flex flex-col gap-1">
            {a.skills.slice(0, 6).map((s) => (
              <div key={s.key} className="flex items-center justify-between text-xs">
                <span className="capitalize text-text-mid">{s.key}</span>
                <span className="font-mono text-text-hi">{s.level}</span>
              </div>
            ))}
          </div>
        </>
      )}

      {a.knowledge.length > 0 && (
        <>
          <Divider />
          <SectionLabel>Knowledge & Science</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            {a.knowledge.slice(0, 8).map((k) => (
              <span key={k} className="rounded-full bg-panel-soft px-2 py-0.5 text-[11px] text-text-mid">
                {k}
              </span>
            ))}
            {a.science.map((s) => (
              <span key={s} className="rounded-full bg-accent/15 px-2 py-0.5 text-[11px] text-accent">
                ⚗ {s}
              </span>
            ))}
          </div>
        </>
      )}

      {a.technologies.length > 0 && (
        <>
          <Divider />
          <SectionLabel>Technologies</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            {a.technologies.map((t) => (
              <span key={t} className="rounded-full bg-panel-soft px-2 py-0.5 text-[11px] text-text-mid">
                {t}
              </span>
            ))}
          </div>
        </>
      )}

      {a.memories.length > 0 && (
        <>
          <Divider />
          <SectionLabel>Memories</SectionLabel>
          <div className="flex flex-col gap-1.5">
            {a.memories.slice(0, 4).map((m, i) => (
              <div key={i} className="text-[11px] text-text-mid">
                <span className="font-mono text-text-low">D{m.day}</span> · {m.description}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function EntityFromSnapshot({
  kind,
  id,
  x,
  y,
  frame,
}: {
  kind: SelectionKind;
  id: number;
  x: number;
  y: number;
  frame: PollFrame;
}) {
  const snap = frame.snapshot;
  if (!snap) return null;

  switch (kind) {
    case "settlement": {
      const s = snap.settlements.find((r) => r[0] === id);
      if (!s) return <NotFound />;
      return (
        <Section>
          <Stat label="Population" value={formatNumber(s[3])} />
          <Stat label="Position" value={`(${x}, ${y})`} />
        </Section>
      );
    }
    case "group": {
      const g = snap.groups.find((r) => r[0] === id);
      if (!g) return <NotFound />;
      return (
        <Section>
          <Stat label="Members" value={g[3]} />
          <Stat label="Position" value={`(${x}, ${y})`} />
        </Section>
      );
    }
    case "conflict": {
      const c = snap.conflicts.find((r) => r[0] === id);
      if (!c) return <NotFound />;
      return (
        <Section>
          <Stat label="Stage" value={CONFLICT_LABELS[c[3]] ?? c[3]} />
          <Stat label="Position" value={`(${x}, ${y})`} />
        </Section>
      );
    }
    case "polity": {
      const p = snap.polities.find((r) => r[0] === id);
      if (!p) return <NotFound />;
      return (
        <Section>
          <Stat label="Population" value={formatNumber(p[3])} />
          <Stat label="Position" value={`(${x}, ${y})`} />
        </Section>
      );
    }
    case "civilization": {
      const c = snap.civilizations.find((r) => r[0] === id);
      if (!c) return <NotFound />;
      return (
        <Section>
          <Stat label="Population" value={formatNumber(c[3])} />
          <Stat label="Position" value={`(${x}, ${y})`} />
        </Section>
      );
    }
    case "war": {
      const w = snap.wars.find((r) => r[0] === id);
      if (!w) return <NotFound />;
      return (
        <Section>
          <Stat label="Days in war" value={w[3]} />
          <Stat label="Position" value={`(${x}, ${y})`} />
        </Section>
      );
    }
    case "culture": {
      const c = snap.cultures.find((r) => r[0] === id);
      if (!c) return <NotFound />;
      return (
        <Section>
          <Stat label="Members" value={c[3]} />
          <Stat label="Position" value={`(${x}, ${y})`} />
        </Section>
      );
    }
    default:
      return null;
  }
}

function Section({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2">{children}</div>;
}

function SocietyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-text-low">{label}</span>
      <span className="text-text-hi">{value}</span>
    </div>
  );
}

function NotFound() {
  return <p className="py-6 text-center text-text-low">No longer present in the world.</p>;
}
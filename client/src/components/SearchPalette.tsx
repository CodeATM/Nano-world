import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Search, X } from "lucide-react";
import { useUI } from "../state/uiStore.ts";
import type { PollFrame } from "../hooks/useSnapshotPoll.ts";
import { useCivilizations, useCultures, useDynasties, usePolities, useWars } from "../hooks/useQueries.ts";
import { formatNumber } from "../lib/format.ts";

/**
 * SearchPalette — ⌘K search across everything in the world: people, groups,
 * settlements, conflicts, polities, civilizations, wars, cultures, dynasties.
 */
export function SearchPalette({ frame }: { frame: PollFrame }) {
  const open = useUI((s) => s.searchOpen);
  const setOpen = useUI((s) => s.setSearchOpen);
  const experimentId = useUI((s) => s.experimentId);
  const setSelection = useUI((s) => s.setSelection);

  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const civs = useCivilizations(experimentId).data?.civilizations ?? [];
  const polities = usePolities(experimentId).data?.polities ?? [];
  const wars = useWars(experimentId).data?.wars ?? [];
  const cultures = useCultures(experimentId).data?.cultures ?? [];
  const dynasties = useDynasties(experimentId).data?.dynasties ?? [];

  useEffect(() => {
    if (open) {
      setQuery("");
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!open);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const snap = frame.snapshot;
    const items: {
      kind: string;
      id: number;
      label: string;
      sub: string;
      x: number;
      y: number;
      highlight?: string;
    }[] = [];

    if (!q) {
      // show a useful default: top of each catalogue
      for (const c of civs.slice(0, 5)) items.push({ kind: "civilization", id: c.id, label: c.name, sub: `Civilization · ${formatNumber(c.population)} people`, x: c.center.x, y: c.center.y });
      for (const p of polities.slice(0, 5)) items.push({ kind: "polity", id: p.id, label: p.name, sub: `Polity · ${formatNumber(p.population)} people`, x: p.center.x, y: p.center.y });
      for (const w of wars.slice(0, 3)) items.push({ kind: "war", id: w.id, label: w.name, sub: `War · ${w.cause}`, x: w.location.x, y: w.location.y });
      return items;
    }

    const match = (v: string | number) => String(v).toLowerCase().includes(q);

    if (snap) {
      // agents
      for (let i = 0; i < snap.agents.length / 3; i++) {
        const flags = snap.agents[i * 3 + 2]!;
        const alive = (flags & 1) === 1;
        if (match(i) || (alive && match(`person ${i}`))) {
          items.push({
            kind: "agent",
            id: i,
            label: `Person #${i}`,
            sub: alive ? "Alive" : "Dead",
            x: snap.agents[i * 3]!,
            y: snap.agents[i * 3 + 1]!,
          });
          if (items.length > 40) break;
        }
      }
      for (const [id, x, y, pop] of snap.settlements) if (match(id) || match(`settlement ${id}`)) items.push({ kind: "settlement", id, label: `Settlement #${id}`, sub: `${formatNumber(pop)} people`, x, y });
      for (const [id, x, y, members] of snap.groups) if (match(id)) items.push({ kind: "group", id, label: `Group #${id}`, sub: `${members} members`, x, y });
      for (const [id, x, y] of snap.conflicts) if (match(id)) items.push({ kind: "conflict", id, label: `Conflict #${id}`, sub: "Ongoing", x, y });
    }
    for (const c of civs) if (match(c.name) || match(c.id)) items.push({ kind: "civilization", id: c.id, label: c.name, sub: `Civilization · ${formatNumber(c.population)}`, x: c.center.x, y: c.center.y });
    for (const p of polities) if (match(p.name) || match(p.id)) items.push({ kind: "polity", id: p.id, label: p.name, sub: `Polity · ${formatNumber(p.population)}`, x: p.center.x, y: p.center.y });
    for (const w of wars) if (match(w.name) || match(w.id)) items.push({ kind: "war", id: w.id, label: w.name, sub: w.cause, x: w.location.x, y: w.location.y });
    for (const c of cultures) if (match(c.name) || match(c.id)) items.push({ kind: "culture", id: c.id, label: c.name, sub: `Culture · ${c.members} members`, x: 0, y: 0 });
    for (const d of dynasties) if (match(d.name) || match(d.id)) items.push({ kind: "dynasty", id: d.id, label: d.name, sub: `Dynasty · ${d.generations} generations`, x: 0, y: 0 });

    return items.slice(0, 50);
  }, [query, frame.snapshot, civs, polities, wars, cultures, dynasties]);

  if (!open) return null;

  const select = (r: (typeof results)[number]) => {
    const kind = r.kind as never;
    setSelection({ kind, id: r.id, x: r.x, y: r.y });
    if (kind === "agent") useUI.getState().setFollowAgentId(r.id);
    setOpen(false);
  };

  return (
    <div
      className="pointer-events-auto absolute inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[12vh] backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <motion.div
        initial={{ scale: 0.98, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.14 }}
        className="w-full max-w-xl overflow-hidden rounded-xl border border-edge-strong bg-panel shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-edge px-3">
          <Search size={15} className="text-text-low" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search people, settlements, civilizations, wars…"
            className="h-11 flex-1 bg-transparent text-sm text-text-hi placeholder:text-text-low focus:outline-none"
          />
          <button onClick={() => setOpen(false)} className="rounded p-1 text-text-low hover:bg-white/8 hover:text-text-hi">
            <X size={15} />
          </button>
        </div>
        <div className="scroll-thin max-h-[50vh] overflow-y-auto p-1.5">
          {results.length === 0 && <div className="py-8 text-center text-sm text-text-low">No matches</div>}
          {results.map((r, i) => (
            <button
              key={`${r.kind}-${r.id}`}
              onClick={() => select(r)}
              className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left transition-colors hover:bg-white/6"
            >
              <div>
                <div className="flex items-center gap-2 text-sm text-text-hi">
                  <span className="rounded bg-panel-soft px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-text-low uppercase">
                    {r.kind}
                  </span>
                  {r.label}
                </div>
                <div className="text-[11px] text-text-low">{r.sub}</div>
              </div>
              <span className="font-mono text-[10px] text-text-low/60">{i + 1}</span>
            </button>
          ))}
        </div>
      </motion.div>
    </div>
  );
}
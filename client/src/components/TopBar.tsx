import { motion } from "framer-motion";
import { Search } from "lucide-react";
import { useUI } from "../state/uiStore.ts";
import type { PollFrame } from "../hooks/useSnapshotPoll.ts";
import { Chip, Kbd, SectionLabel, Stat } from "./ui.tsx";
import { formatNumber } from "../lib/format.ts";

/**
 * TopBar — a slim Google-Maps-style top bar: experiment title + date on the
 * left, a compact live-stats strip in the middle, search + status on the right.
 */
export function TopBar({ frame }: { frame: PollFrame }) {
  const connected = useUI((s) => s.connected);
  const lastError = useUI((s) => s.lastError);
  const setSearchOpen = useUI((s) => s.setSearchOpen);

  const snap = frame.snapshot;
  const exp = frame.experiment;

  return (
    <motion.header
      initial={{ y: -24, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.25 }}
      className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-2 p-3"
    >
      {/* left: title + date */}
      <div className="pointer-events-auto flex flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="flex size-2 items-center justify-center">
            <span
              className={connected ? "live-dot size-2 rounded-full bg-accent" : "size-2 rounded-full bg-danger/70"}
            />
          </span>
          <h1 className="text-sm font-semibold tracking-tight text-text-hi">
            {exp?.name ?? "Artificial World"}
          </h1>
        </div>
        {snap && (
          <div className="flex items-center gap-1.5 text-[11px] text-text-low">
            <span className="font-mono">Day {snap.day}</span>
            <span className="text-text-low/50">·</span>
            <span className="font-mono">Year {snap.year}</span>
            <span className="text-text-low/50">·</span>
            <span>{exp?.status}</span>
          </div>
        )}
        {lastError && (
          <span className="text-[10px] text-danger/80">{lastError}</span>
        )}
      </div>

      {/* middle: live stats strip */}
      {snap && (
        <div className="pointer-events-auto hidden items-center gap-4 rounded-xl border border-edge bg-panel/80 px-4 py-1.5 backdrop-blur md:flex">
          <Stat label="People" value={formatNumber(snap.stats.living)} />
          <span className="h-6 w-px bg-edge" />
          <Stat label="Births" value={formatNumber(snap.stats.birthsTotal)} />
          <span className="h-6 w-px bg-edge" />
          <Stat label="Deaths" value={formatNumber(snap.stats.deathsTotal)} />
          <span className="h-6 w-px bg-edge" />
          <Stat label="Food" value={formatNumber(snap.stats.food)} />
          <span className="h-6 w-px bg-edge" />
          <Stat label="Settlements" value={formatNumber(snap.stats.settlements)} />
          <span className="h-6 w-px bg-edge" />
          <Stat label="Groups" value={formatNumber(snap.stats.groups)} />
          <span className="h-6 w-px bg-edge" />
          <Stat label="Civs" value={formatNumber(snap.stats.civilizations)} />
          <span className="h-6 w-px bg-edge" />
          <Stat label="Wars" value={formatNumber(snap.stats.wars)} />
        </div>
      )}

      {/* right: search + connection */}
      <div className="pointer-events-auto flex items-center gap-2">
        <button
          onClick={() => setSearchOpen(true)}
          className="flex h-9 items-center gap-2 rounded-lg border border-edge bg-panel/80 px-3 text-sm text-text-mid transition-colors hover:bg-panel-soft hover:text-text-hi"
        >
          <Search size={14} />
          <span className="hidden sm:inline">Search the world…</span>
          <Kbd>⌘K</Kbd>
        </button>
        <Chip dot={connected ? "#3ecfa8" : "#ff6b6b"}>
          {connected ? "Live" : "Offline"}
        </Chip>
      </div>
    </motion.header>
  );
}

export function MobileStats({ frame }: { frame: PollFrame }) {
  const snap = frame.snapshot;
  if (!snap) return null;
  return (
    <div className="flex items-center justify-around gap-2 px-3 pb-1 md:hidden">
      <SectionLabel>People</SectionLabel>
      <span className="font-mono text-sm text-text-hi">{formatNumber(snap.stats.living)}</span>
      <SectionLabel>Settlements</SectionLabel>
      <span className="font-mono text-sm text-text-hi">{formatNumber(snap.stats.settlements)}</span>
      <SectionLabel>Civs</SectionLabel>
      <span className="font-mono text-sm text-text-hi">{formatNumber(snap.stats.civilizations)}</span>
    </div>
  );
}
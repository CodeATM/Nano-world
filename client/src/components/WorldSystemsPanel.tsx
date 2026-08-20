import { motion } from "framer-motion";
import { useState } from "react";
import { useUI } from "../state/uiStore.ts";
import type { PollFrame } from "../hooks/useSnapshotPoll.ts";
import {
  useBeliefs,
  useCivilizations,
  useCultures,
  useCurrencies,
  useDynasties,
  useFigures,
  usePolities,
  useWars,
} from "../hooks/useQueries.ts";
import { Divider, Panel, SectionLabel, Stat } from "./ui.tsx";
import { formatNumber } from "../lib/format.ts";
import { CIVILIZATION_PALETTE, POLITY_PALETTE } from "../lib/colors.ts";

type Tab = "systems" | "society" | "economy";

/**
 * WorldSystemsPanel — a browsable catalogue of the Phase 7-10 structures that
 * emerged: civilizations, polities, wars, cultures, beliefs, dynasties,
 * currencies and figures. Data comes from the server's dedicated reads.
 */
export function WorldSystemsPanel({ frame }: { frame: PollFrame }) {
  const panels = useUI((s) => s.panels);
  const togglePanel = useUI((s) => s.togglePanel);
  const experimentId = useUI((s) => s.experimentId);
  const setSelection = useUI((s) => s.setSelection);
  const [tab, setTab] = useState<Tab>("systems");

  const civs = useCivilizations(experimentId).data?.civilizations ?? [];
  const polities = usePolities(experimentId).data?.polities ?? [];
  const wars = useWars(experimentId).data?.wars ?? [];
  const cultures = useCultures(experimentId).data?.cultures ?? [];
  const beliefs = useBeliefs(experimentId).data?.beliefs ?? [];
  const currencies = useCurrencies(experimentId).data?.currencies ?? [];
  const dynasties = useDynasties(experimentId).data?.dynasties ?? [];
  const figures = useFigures(experimentId).data?.figures ?? [];

  if (!panels.systems) return null;

  const stats = frame.snapshot?.stats;

  return (
    <motion.div
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 24, opacity: 0 }}
      transition={{ duration: 0.18 }}
      className="pointer-events-auto relative w-80 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:top-auto max-md:w-full max-md:max-h-[70vh] max-md:rounded-b-none max-md:rounded-t-2xl max-md:border-b-0 max-md:border-x-0"
    >
      <Panel title="World systems" onClose={() => togglePanel("systems")} className="max-h-[68vh]">
        <div className="flex border-b border-edge">
          {(["systems", "society", "economy"] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 px-2 py-1.5 text-[11px] font-medium capitalize transition-colors ${
                tab === t ? "border-b-2 border-accent text-accent" : "text-text-low hover:text-text-mid"
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="scroll-thin max-h-[58vh] flex-1 overflow-y-auto p-3">
          {tab === "systems" && (
            <div className="flex flex-col gap-4">
              {stats && (
                <div className="grid grid-cols-4 gap-2">
                  <Stat label="Civs" value={formatNumber(stats.civilizations)} />
                  <Stat label="Polities" value={formatNumber(stats.polities)} />
                  <Stat label="Wars" value={formatNumber(stats.wars)} />
                  <Stat label="Cultures" value={formatNumber(stats.cultures)} />
                </div>
              )}
              <Divider />

              <SectionLabel>Civilizations</SectionLabel>
              {civs.length === 0 && <Empty text="No civilizations have formed yet." />}
              {civs.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelection({ kind: "civilization", id: c.id, x: c.center.x, y: c.center.y })}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-white/5"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm text-text-hi">
                      <span className="size-2 rounded-full" style={{ background: CIVILIZATION_PALETTE[c.id % CIVILIZATION_PALETTE.length] }} />
                      {c.name}
                    </div>
                    <div className="text-[10px] text-text-low">
                      Founded day {c.foundingDay} · {formatNumber(c.population)} people
                      {c.collapseDay !== null ? ` · collapsed day ${c.collapseDay}` : ""}
                    </div>
                  </div>
                </button>
              ))}

              <SectionLabel>Polities</SectionLabel>
              {polities.length === 0 && <Empty text="No polities have formed yet." />}
              {polities.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setSelection({ kind: "polity", id: p.id, x: p.center.x, y: p.center.y })}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-white/5"
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm text-text-hi">
                      <span className="size-2 rounded-full" style={{ background: POLITY_PALETTE[p.id % POLITY_PALETTE.length] }} />
                      {p.name}
                      <span className="rounded bg-panel-soft px-1 text-[9px] text-text-low uppercase">{p.type}</span>
                    </div>
                    <div className="text-[10px] text-text-low">
                      {formatNumber(p.population)} people · cohesion {p.cohesion}
                      {p.collapseDay !== null ? ` · collapsed day ${p.collapseDay}` : ""}
                    </div>
                  </div>
                </button>
              ))}

              <SectionLabel>Wars</SectionLabel>
              {wars.length === 0 && <Empty text="No wars yet." />}
              {wars.map((w) => (
                <button
                  key={w.id}
                  onClick={() => setSelection({ kind: "war", id: w.id, x: w.location.x, y: w.location.y })}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left hover:bg-white/5"
                >
                  <div className="text-sm text-text-hi">{w.name}</div>
                  <div className="text-[10px] text-text-low">
                    {w.sideA} vs {w.sideB}
                    {w.endDay === null ? " · ongoing" : ` · ended day ${w.endDay}`}
                  </div>
                </button>
              ))}
            </div>
          )}

          {tab === "society" && (
            <div className="flex flex-col gap-4">
              <SectionLabel>Cultures</SectionLabel>
              {cultures.length === 0 && <Empty text="No cultures yet." />}
              {cultures.map((c) => (
                <button
                  key={c.id}
                  onClick={() => setSelection({ kind: "culture", id: c.id, x: 0, y: 0 })}
                  className="w-full rounded-lg px-2 py-1.5 text-left hover:bg-white/5"
                >
                  <div className="text-sm text-text-hi">{c.name}</div>
                  <div className="text-[10px] text-text-low">{c.members} members · founded day {c.foundingDay}</div>
                </button>
              ))}

              <SectionLabel>Beliefs</SectionLabel>
              {beliefs.length === 0 && <Empty text="No belief systems yet." />}
              {beliefs.map((b) => (
                <div key={b.id} className="rounded-lg px-2 py-1.5">
                  <div className="text-sm text-text-hi">{b.name}</div>
                  <div className="text-[10px] text-text-low">{b.followers} followers · founded day {b.foundingDay}</div>
                </div>
              ))}

              <SectionLabel>Dynasties</SectionLabel>
              {dynasties.length === 0 && <Empty text="No dynasties yet." />}
              {dynasties.map((d) => (
                <div key={d.id} className="rounded-lg px-2 py-1.5">
                  <div className="text-sm text-text-hi">{d.name}</div>
                  <div className="text-[10px] text-text-low">
                    {d.members} members · {d.generations} generations · wealth {formatNumber(d.totalWealth)}
                  </div>
                </div>
              ))}

              <SectionLabel>Historical figures</SectionLabel>
              {figures.length === 0 && <Empty text="No remembered figures yet." />}
              {figures.map((f, i) => (
                <div key={i} className="rounded-lg px-2 py-1.5">
                  <div className="text-sm text-text-hi">{String((f as { name?: string }).name ?? `Figure #${(f as { id?: number }).id ?? i}`)}</div>
                  <div className="text-[10px] text-text-low">{JSON.stringify(f).slice(0, 120)}</div>
                </div>
              ))}
            </div>
          )}

          {tab === "economy" && (
            <div className="flex flex-col gap-4">
              <SectionLabel>Currencies</SectionLabel>
              {currencies.length === 0 && <Empty text="No currencies minted yet." />}
              {currencies.map((c) => (
                <div key={c.id} className="rounded-lg px-2 py-1.5">
                  <div className="flex items-center justify-between text-sm text-text-hi">
                    {c.name}
                    <span className="rounded bg-accent/15 px-1.5 py-0.5 font-mono text-[10px] text-accent">
                      {formatNumber(c.supply)} minted
                    </span>
                  </div>
                  <div className="text-[10px] text-text-low">
                    Issued by {c.issuer} on day {c.mintedDay} · value {c.value.toFixed(2)} · stability {c.stability}
                  </div>
                </div>
              ))}
              <Divider />
              {stats && (
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="Trades" value={formatNumber(stats.trades)} />
                  <Stat label="Infra" value={formatNumber(stats.infrastructure)} />
                  <Stat label="Science" value={formatNumber(stats.scienceFindings)} />
                </div>
              )}
            </div>
          )}
        </div>
      </Panel>
    </motion.div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-2 py-1 text-[11px] text-text-low">{text}</p>;
}
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useUI } from "../state/uiStore.ts";
import { useResults } from "../hooks/useQueries.ts";
import { Btn, Divider, SectionLabel, Stat } from "./ui.tsx";
import { formatDurationDays, formatNumber } from "../lib/format.ts";
import type { ExperimentResult } from "../lib/types.ts";

function deathCauseColor(key: string): string {
  switch (key) {
    case "starvation": return "#ff6b3d";
    case "disease": return "#ff5b5b";
    case "conflict": return "#e5a6ff";
    case "oldAge": return "#9aa3ad";
    default: return "#a3adc2";
  }
}

/**
 * ResultsModal — shown when an experiment completes. All data is the real
 * ExperimentResult from the server, broken down by the same categories as V1.
 */
export function ResultsModal({
  experimentId,
  status,
}: {
  experimentId: string | null;
  status?: string;
}) {
  const setFollowAgentId = useUI((s) => s.setFollowAgentId);
  const setSelection = useUI((s) => s.setSelection);
  const { data, isFetching } = useResults(experimentId);
  const [closed, setClosed] = useState(false);

  const completed = status === "completed";

  // Esc closes the modal.
  useEffect(() => {
    if (!completed || closed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setClosed(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [completed, closed]);

  if (!completed || closed) return null;
  const result: ExperimentResult | undefined = data?.result;
  const name = "World";

  return (
    <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ scale: 0.97, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ duration: 0.18 }}
        className="w-full max-w-2xl max-h-[82vh] overflow-hidden rounded-2xl border border-edge-strong bg-panel shadow-2xl shadow-black/60"
      >
        <div className="flex items-center justify-between border-b border-edge px-5 py-3">
          <div>
            <h2 className="text-base font-semibold text-text-hi">{name}</h2>
            <p className="text-[11px] text-text-low">Run complete — the world ended after {result ? formatDurationDays(result.durationDays) : "…"}.</p>
          </div>
          <Btn size="sm" variant="soft" onClick={() => setClosed(true)}>
            Close
          </Btn>
        </div>

        <div className="scroll-thin max-h-[64vh] overflow-y-auto p-5">
          {!result && isFetching && <p className="py-10 text-center text-text-low">Crunching the history…</p>}
          {result && (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                <Stat label="Started" value={result.initialPopulation} hint="people" />
                <Stat label="Final" value={result.finalLiving} hint={`of ${result.finalPopulation}`} />
                <Stat label="Births" value={result.births} />
                <Stat label="Deaths" value={result.deaths} />
                <Stat label="Generations" value={result.generations} />
                <Stat label="Avg lifespan" value={Math.round(result.avgLifespan)} hint="days" />
                <Stat label="Families" value={result.families} />
                <Stat label="Food left" value={formatNumber(result.foodRemaining)} />
              </div>

              <Divider />
              <SectionLabel>Death causes</SectionLabel>
              <div className="flex h-3 w-full overflow-hidden rounded-full bg-panel-soft">
                {(["starvation", "healthReachedZero", "oldAge", "disease", "conflict"] as const).map((key) => {
                  const value = result.deathCauses[key];
                  if (!value) return null;
                  const total = Math.max(1, result.deaths);
                  return (
                    <div
                      key={key}
                      style={{ width: `${(value / total) * 100}%`, background: deathCauseColor(key) }}
                      title={`${key}: ${value}`}
                    />
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-3 text-[10px] text-text-low">
                {(["starvation", "healthReachedZero", "oldAge", "disease", "conflict"] as const).map((key) => (
                  <span key={key} className="flex items-center gap-1.5">
                    <span className="size-2 rounded-sm" style={{ background: deathCauseColor(key) }} />
                    {key} {result.deathCauses[key]}
                  </span>
                ))}
              </div>
              <p className="text-xs text-text-mid">
                Dominant cause of death: <span className="font-medium text-text-hi">{result.dominantDeathCause}</span>
              </p>

              <Divider />
              <SectionLabel>World that emerged</SectionLabel>
              <div className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3">
                <Stat label="Trades" value={result.trades} />
                <Stat label="Migrations" value={result.migrations} />
                <Stat label="Settlements" value={result.settlements} hint={`${result.settlementFormations} formed`} />
                <Stat label="Groups" value={result.groups} />
                <Stat label="Conflicts" value={result.conflicts} />
                <Stat label="Languages" value={result.languages} />
                <Stat label="Knowledge" value={result.knowledge} />
                <Stat label="Technologies" value={result.technologies} />
                <Stat label="Diseases" value={result.diseaseOutbreaks} hint="outbreaks" />
                <Stat label="Civilizations" value={result.civilizations} />
                <Stat label="Polities" value={result.polities} />
                <Stat label="Wars" value={result.wars} />
                <Stat label="Cultures" value={result.cultures} />
                <Stat label="Beliefs" value={result.beliefs} />
                <Stat label="Dynasties" value={result.dynasties} />
                <Stat label="Currencies" value={result.currencies} />
                <Stat label="Science" value={result.scienceFindings} />
                <Stat label="Figures" value={result.figures} />
              </div>

              <Divider />
              <div className="flex items-center justify-between">
                <p className="text-[11px] text-text-low">
                  Wood {formatNumber(result.resourcesRemaining.wood)} · Stone {formatNumber(result.resourcesRemaining.stone)} remaining
                </p>
                <Btn
                  size="sm"
                  onClick={() => {
                    setClosed(true);
                    setFollowAgentId(null);
                    setSelection(null);
                  }}
                >
                  Explore the ruins
                </Btn>
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
}
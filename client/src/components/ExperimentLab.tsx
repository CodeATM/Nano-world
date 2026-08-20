import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { create } from "zustand";
import { useSchema, useExperiments } from "../hooks/useQueries.ts";
import { PRESETS, PRESET_ORDER } from "../lib/presets.ts";
import { toConfigValue } from "../lib/api.ts";
import { Btn, Chip, SectionLabel, Spinner } from "./ui.tsx";
import { formatAge, formatNumber } from "../lib/format.ts";
import { useNow } from "../hooks/useSnapshotPoll.ts";
import type { ExperimentInfo } from "../lib/types.ts";
import type { ConfigSchemaField } from "../lib/types.ts";

// A tiny local store for the create-form draft (NOT simulation state).
interface DraftState {
  name: string;
  preset: string;
  values: Record<string, number | string>;
  set: (patch: Partial<DraftState>) => void;
  setField: (key: string, value: number | string) => void;
}
const useDraft = create<DraftState>()((set) => ({
  name: "",
  preset: "classic",
  values: {},
  set: (patch) => set(patch),
  setField: (key, value) =>
    set((s) => ({ values: { ...s.values, [key]: value } })),
}));

/**
 * ExperimentLab — the entry screen when no world is open: pick an existing
 * experiment or create a new one from the schema + presets. Mirrors the V1
 * lab but rebuilt in the new design language.
 */
export function ExperimentLab({ onOpen }: { onOpen: (id: string) => void }) {
  const { data: schemaData, isLoading: schemaLoading } = useSchema();
  const { data: expData, isLoading: expLoading } = useExperiments();
  const now = useNow(1000);

  if (schemaLoading || expLoading)
    return (
      <div className="flex h-full items-center justify-center gap-3 text-text-mid">
        <Spinner /> Connecting to the world server…
      </div>
    );

  const schema = schemaData?.schema;
  const experiments = expData?.experiments ?? [];

  return (
    <div className="scroll-thin h-full overflow-y-auto bg-ink">
      <div className="mx-auto flex min-h-full w-full max-w-5xl flex-col px-6 py-10">
        <motion.header
          initial={{ y: -12, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className="mb-8"
        >
          <div className="flex items-center gap-2">
            <span className="live-dot size-2 rounded-full bg-accent" />
            <h1 className="text-xl font-semibold tracking-tight text-text-hi">Artificial World</h1>
          </div>
          <p className="mt-1 text-sm text-text-mid">
            A small deterministic world of families, memory and emerging civilization. Choose a world to explore.
          </p>
        </motion.header>

        {experiments.length > 0 && (
          <motion.section initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-10">
            <SectionLabel className="mb-3">Open worlds</SectionLabel>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {experiments.map((e) => (
                <WorldCard key={e.id} e={e} now={now} onOpen={onOpen} />
              ))}
            </div>
          </motion.section>
        )}

        {schema && (
          <CreateWorld
            schema={schema.fields}
            groups={schema.groups}
            onOpen={onOpen}
            experiments={experiments}
          />
        )}
      </div>
    </div>
  );
}

function WorldCard({ e, now, onOpen }: { e: ExperimentInfo; now: number; onOpen: (id: string) => void }) {
  const statusColor =
    e.status === "running" ? "#3ecfa8" : e.status === "completed" ? "#f0b25a" : e.status === "failed" ? "#ff6b6b" : "#a3adc2";
  return (
    <button
      onClick={() => onOpen(e.id)}
      className="group flex flex-col gap-2 rounded-xl border border-edge bg-panel p-4 text-left transition-colors hover:border-edge-strong hover:bg-panel-soft"
    >
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-text-hi">{e.name}</span>
        <Chip dot={statusColor}>{e.status}</Chip>
      </div>
      <div className="flex gap-4 text-[11px] text-text-low">
        <span>Day {e.day}</span>
        <span>Year {e.year}</span>
        <span>{formatNumber(e.initialPopulation)} pop</span>
      </div>
      <div className="text-[10px] text-text-low/70">created {formatAge(e.createdAt, now)} ago</div>
    </button>
  );
}

function CreateWorld({
  schema,
  groups,
  onOpen,
  experiments,
}: {
  schema: ConfigSchemaField[];
  groups: { key: string; label: string }[];
  onOpen: (id: string) => void;
  experiments: ExperimentInfo[];
}) {
  const draft = useDraft();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const byGroup = useMemo(() => {
    const m = new Map<string, ConfigSchemaField[]>();
    for (const f of schema) {
      if (f.key === "seed") continue;
      if (!m.has(f.group)) m.set(f.group, []);
      m.get(f.group)!.push(f);
    }
    return m;
  }, [schema]);

  const applyPreset = (key: string) => {
    const preset = PRESETS[key] ?? PRESETS.classic!;
    const values: Record<string, number | string> = {};
    for (const f of schema) {
      const override = preset.overrides[f.key];
      values[f.key] = override !== undefined ? override : f.default;
    }
    useDraft.setState({ preset: key, values });
  };

  const initialValues = useMemo(() => {
    const values: Record<string, number | string> = {};
    for (const f of schema) values[f.key] = f.default;
    return values;
  }, [schema]);

  const effectiveValues = { ...initialValues, ...draft.values };

  const create = async () => {
    setCreating(true);
    setError(null);
    try {
      const config: Record<string, unknown> = {};
      for (const f of schema) {
        const v = effectiveValues[f.key] ?? f.default;
        config[f.key] = toConfigValue(f, v);
      }
      const name = draft.name.trim() || `${PRESETS[draft.preset]?.label ?? "World"} #${experiments.length + 1}`;
      const res = await fetch("/api/experiments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, config }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      onOpen(data.experiment.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  return (
    <motion.section initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
      <SectionLabel className="mb-3">Create a world</SectionLabel>
      <div className="rounded-xl border border-edge bg-panel p-5">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex flex-1 flex-col gap-1">
            <span className="text-[11px] font-medium text-text-mid">Name</span>
            <input
              value={draft.name}
              onChange={(e) => draft.set({ name: e.target.value })}
              placeholder="e.g. The Dawn of Trade"
              className="h-9 rounded-lg border border-edge bg-panel-soft px-3 text-sm text-text-hi placeholder:text-text-low focus:border-accent/60 focus:outline-none"
            />
          </label>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => useDraft.setState({ name: "" })}
              className="h-9 rounded-lg border border-edge px-3 text-xs text-text-mid transition-colors hover:bg-white/5"
            >
              Clear
            </button>
          </div>
        </div>

        <div className="mb-5">
          <SectionLabel className="mb-2">Presets</SectionLabel>
          <div className="flex flex-wrap gap-1.5">
            {PRESET_ORDER.map((key) => {
              const preset = PRESETS[key]!;
              const active = draft.preset === key;
              return (
                <button
                  key={key}
                  onClick={() => applyPreset(key)}
                  title={preset.description}
                  className={`rounded-lg px-3 py-1.5 text-xs transition-colors ${
                    active
                      ? "bg-accent/20 text-accent ring-1 ring-accent/40"
                      : "bg-panel-soft text-text-mid hover:bg-white/8 hover:text-text-hi"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="scroll-thin max-h-[40vh] overflow-y-auto pr-1">
          {groups.map((g) => {
            const fields = byGroup.get(g.key);
            if (!fields || fields.length === 0) return null;
            return (
              <div key={g.key} className="mb-4">
                <SectionLabel className="mb-1.5">{g.label}</SectionLabel>
                <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                  {fields.map((f) => {
                    const value = effectiveValues[f.key];
                    return (
                      <label key={f.key} className="flex flex-col gap-0.5" title={f.description}>
                        <span className="flex items-center gap-1 text-[10px] text-text-low">
                          {f.label}
                          {f.runtime ? (
                            <span className="rounded bg-teal/15 px-1 text-[8px] text-teal">live</span>
                          ) : (
                            <span className="rounded bg-panel-soft px-1 text-[8px] text-text-low/60">restart</span>
                          )}
                        </span>
                        {f.type === "select" ? (
                          <select
                            value={String(value)}
                            onChange={(e) => draft.setField(f.key, e.target.value)}
                            className="h-7 rounded-md border border-edge bg-panel-soft px-2 text-xs text-text-hi focus:border-accent/60 focus:outline-none"
                          >
                            {(f.options ?? []).map((o) => (
                              <option key={o} value={o}>
                                {o}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              value={Number(value)}
                              min={f.min}
                              max={f.max}
                              step={f.step}
                              onChange={(e) => draft.setField(f.key, Number(e.target.value))}
                              className="h-7 w-full rounded-md border border-edge bg-panel-soft px-2 font-mono text-xs text-text-hi focus:border-accent/60 focus:outline-none"
                            />
                            {f.type === "percent" && <span className="text-[10px] text-text-low">%</span>}
                          </div>
                        )}
                      </label>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {error && <p className="mt-3 text-xs text-danger">{error}</p>}

        <div className="mt-4 flex items-center justify-between gap-3 border-t border-edge pt-4">
          <p className="text-[11px] text-text-low">
            The simulation runs on the server; the viewer is a pure observer.
          </p>
          <Btn variant="primary" onClick={create} disabled={creating}>
            {creating ? <Spinner className="size-4" /> : null}
            {creating ? "Creating…" : "Create world"}
          </Btn>
        </div>
      </div>
    </motion.section>
  );
}
/**
 * api.ts — Thin typed REST client for the Artificial World backend.
 *
 * Everything is a pure observer call (GET) or an observer-safe command
 * (start/pause/step/...). The simulation is always authoritative.
 */
import type {
  AgentDetail,
  BeliefRead,
  CivilizationRead,
  ConfigSchema,
  CultureRead,
  CurrencyRead,
  DynastyRead,
  EventRecord,
  ExperimentInfo,
  ExperimentResult,
  PolityRead,
  SchoolRead,
  SeriesPoint,
  SnapshotPayload,
  TerrainWorld,
  WarRead,
} from "./types.ts";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    const body = await res.text();
    let message = `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(body);
      message = parsed.error || message;
    } catch {
      if (body) message = body;
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export interface ExperimentPayload {
  experiment: ExperimentInfo;
}

export interface SnapshotPollParams {
  afterEvent?: number;
  afterFoodSeq?: number;
  afterResourceSeq?: number;
}

export interface ResultsPayload {
  result: ExperimentResult;
  timeline: SeriesPoint[];
}

export interface WorldPayload {
  world: TerrainWorld;
  weatherRegionSize: number;
}

export const api = {
  // ---- schema / experiments -------------------------------------------------
  schema: () => request<{ schema: ConfigSchema }>("/api/config-schema"),
  listExperiments: () => request<{ experiments: ExperimentInfo[] }>("/api/experiments"),
  createExperiment: (name: string, config: Record<string, unknown>) =>
    request<ExperimentPayload>("/api/experiments", {
      method: "POST",
      body: JSON.stringify({ name, config }),
    }),
  experiment: (id: string) => request<ExperimentPayload>(`/api/experiments/${id}`),
  deleteExperiment: (id: string) =>
    request<{ ok: true }>(`/api/experiments/${id}`, { method: "DELETE" }),

  // ---- commands (observer-safe) ----------------------------------------------
  command: (id: string, action: string, body?: Record<string, unknown>) =>
    request<ExperimentPayload>(`/api/experiments/${id}/${action}`, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    }),

  // ---- reads ------------------------------------------------------------------
  snapshot: (id: string, params: SnapshotPollParams) => {
    const q = new URLSearchParams();
    if (params.afterEvent !== undefined) q.set("afterEvent", String(params.afterEvent));
    if (params.afterFoodSeq !== undefined) q.set("afterFoodSeq", String(params.afterFoodSeq));
    if (params.afterResourceSeq !== undefined) q.set("afterResourceSeq", String(params.afterResourceSeq));
    const suffix = q.toString() ? `?${q.toString()}` : "";
    return request<SnapshotPayload>(`/api/experiments/${id}/snapshot${suffix}`);
  },
  agent: (id: string, agentId: number) =>
    request<{ agent: AgentDetail }>(`/api/experiments/${id}/agent/${agentId}`),
  world: (id: string) => request<WorldPayload>(`/api/experiments/${id}/world`),
  results: (id: string) => request<ResultsPayload>(`/api/experiments/${id}/results`),
  civilizations: (id: string) => request<{ civilizations: CivilizationRead[] }>(`/api/experiments/${id}/civilizations`),
  polities: (id: string) => request<{ polities: PolityRead[] }>(`/api/experiments/${id}/polities`),
  wars: (id: string) => request<{ wars: WarRead[] }>(`/api/experiments/${id}/wars`),
  cultures: (id: string) => request<{ cultures: CultureRead[] }>(`/api/experiments/${id}/cultures`),
  beliefs: (id: string) => request<{ beliefs: BeliefRead[] }>(`/api/experiments/${id}/beliefs`),
  currencies: (id: string) => request<{ currencies: CurrencyRead[] }>(`/api/experiments/${id}/currencies`),
  schools: (id: string) => request<{ schools: SchoolRead[] }>(`/api/experiments/${id}/schools`),
  dynasties: (id: string) => request<{ dynasties: DynastyRead[] }>(`/api/experiments/${id}/dynasties`),
  figures: (id: string) => request<{ figures: unknown[] }>(`/api/experiments/${id}/figures`),
  history: (id: string) => request<{ history: unknown[] }>(`/api/experiments/${id}/history`),
  eventChain: (id: string, eventId: number) =>
    request<{ chain: EventRecord[] }>(`/api/experiments/${id}/event-chain/${eventId}`),
};

/** Scales a client value into the config's unit (percent -> fraction). */
export function toConfigValue(field: { type: string; scale: number }, clientValue: number | string): number | string {
  if (field.type === "select") return clientValue;
  return (clientValue as number) / field.scale;
}
/**
 * useQueries.ts — TanStack Query hooks for the server's static-ish reads.
 *
 * These are the classic "fetch + cache + refetch" cases the task mentions:
 * schema, world terrain, agent detail, results, and the Phase 7-10 catalogues.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api.ts";

export function useSchema() {
  return useQuery({
    queryKey: ["schema"],
    queryFn: api.schema,
    staleTime: Infinity,
    retry: 2,
  });
}

export function useExperiments() {
  return useQuery({
    queryKey: ["experiments"],
    queryFn: api.listExperiments,
    refetchInterval: 2000,
  });
}

export function useWorld(experimentId: string | null) {
  return useQuery({
    queryKey: ["world", experimentId],
    queryFn: () => api.world(experimentId!),
    enabled: !!experimentId,
    staleTime: 30_000,
  });
}

export function useAgentDetail(experimentId: string | null, agentId: number | null) {
  return useQuery({
    queryKey: ["agent", experimentId, agentId],
    queryFn: () => api.agent(experimentId!, agentId!),
    enabled: !!experimentId && agentId !== null,
    refetchInterval: (query) => {
      const agent = query.state.data?.agent;
      return agent && agent.alive ? 3000 : false;
    },
  });
}

export function useResults(experimentId: string | null) {
  return useQuery({
    queryKey: ["results", experimentId],
    queryFn: () => api.results(experimentId!),
    enabled: !!experimentId,
  });
}

export function useCivilizations(experimentId: string | null) {
  return useQuery({
    queryKey: ["civilizations", experimentId],
    queryFn: () => api.civilizations(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 4000,
  });
}

export function usePolities(experimentId: string | null) {
  return useQuery({
    queryKey: ["polities", experimentId],
    queryFn: () => api.polities(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 4000,
  });
}

export function useWars(experimentId: string | null) {
  return useQuery({
    queryKey: ["wars", experimentId],
    queryFn: () => api.wars(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 4000,
  });
}

export function useCultures(experimentId: string | null) {
  return useQuery({
    queryKey: ["cultures", experimentId],
    queryFn: () => api.cultures(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 4000,
  });
}

export function useBeliefs(experimentId: string | null) {
  return useQuery({
    queryKey: ["beliefs", experimentId],
    queryFn: () => api.beliefs(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 4000,
  });
}

export function useCurrencies(experimentId: string | null) {
  return useQuery({
    queryKey: ["currencies", experimentId],
    queryFn: () => api.currencies(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 4000,
  });
}

export function useDynasties(experimentId: string | null) {
  return useQuery({
    queryKey: ["dynasties", experimentId],
    queryFn: () => api.dynasties(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 6000,
  });
}

export function useFigures(experimentId: string | null) {
  return useQuery({
    queryKey: ["figures", experimentId],
    queryFn: () => api.figures(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 6000,
  });
}

export function useHistory(experimentId: string | null) {
  return useQuery({
    queryKey: ["history", experimentId],
    queryFn: () => api.history(experimentId!),
    enabled: !!experimentId,
    refetchInterval: 8000,
  });
}

export function useEventChain(experimentId: string | null, eventId: number | null) {
  return useQuery({
    queryKey: ["event-chain", experimentId, eventId],
    queryFn: () => api.eventChain(experimentId!, eventId!),
    enabled: !!experimentId && eventId !== null,
  });
}

// ---- commands --------------------------------------------------------------

export function useExperimentCommand(experimentId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ action, body }: { action: string; body?: Record<string, unknown> }) =>
      api.command(experimentId!, action, body),
    onSuccess: (data) => {
      queryClient.setQueryData(["experiment-info", experimentId], data);
      queryClient.invalidateQueries({ queryKey: ["experiments"] });
    },
  });
}
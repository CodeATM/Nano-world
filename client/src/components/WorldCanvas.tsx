import { useEffect, useRef } from "react";
import { useUI } from "../state/uiStore.ts";
import type { PollFrame } from "../hooks/useSnapshotPoll.ts";
import { WorldRenderer3D } from "../world/WorldRenderer3D.ts";
import { registerRenderer } from "../world/rendererRegistry.ts";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api.ts";

/**
 * WorldCanvas — mounts the Three.js (WebGL) renderer and streams snapshot frames into it.
 * The renderer object lives in a ref; React never re-renders per entity.
 */
export function WorldCanvas({
  experimentId,
  frame,
}: {
  experimentId: string;
  frame: PollFrame;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<WorldRenderer3D | null>(null);
  const queryClient = useQueryClient();

  const layers = useUI((s) => s.layers);
  const selection = useUI((s) => s.selection);
  const followAgentId = useUI((s) => s.followAgentId);
  const recenterRequest = useUI((s) => s.recenterRequest);

  // Create the renderer once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const renderer = new WorldRenderer3D({
      container,
      callbacks: {
        onPick: (kind, id, x, y) => {
          useUI.getState().setSelection({ kind, id, x, y });
          useUI.getState().setFollowAgentId(null);
        },
      },
    });
    rendererRef.current = renderer;
    registerRenderer(renderer);
    return () => {
      renderer.dispose();
      rendererRef.current = null;
      registerRenderer(null);
    };
  }, []);

  // Load world terrain once per experiment.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    void queryClient
      .fetchQuery({
        queryKey: ["world", experimentId],
        queryFn: () => api.world(experimentId),
      })
      .then(({ world }) => {
        renderer.setWorld(world);
      });
  }, [experimentId, queryClient]);

  // Stream frames + events into the renderer.
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !frame.snapshot) return;
    renderer.setSnapshot(frame.snapshot);
    if (frame.events.length > 0) renderer.setEvents(frame.events);
  }, [frame]);

  // Layer visibility.
  useEffect(() => {
    rendererRef.current?.setLayers(layers as Record<string, boolean>);
  }, [layers]);

  // Selection + follow.
  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.setSelection(selection);
    r.setFollowAgentId(followAgentId);
  }, [selection, followAgentId]);

  // Recenter request.
  useEffect(() => {
    if (recenterRequest > 0) rendererRef.current?.requestRecenter();
  }, [recenterRequest]);

  // Day / night from the simulation clock.
  useEffect(() => {
    const hour = frame.experiment?.hour;
    if (hour !== undefined) rendererRef.current?.setTimeOfDay(hour);
  }, [frame.experiment?.hour]);

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-0"
      aria-label="World view"
      style={{ cursor: "grab", touchAction: "none" }}
    />
  );
}
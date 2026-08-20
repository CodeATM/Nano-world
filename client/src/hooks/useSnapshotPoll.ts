/**
 * useSnapshotPoll.ts — Live snapshot polling.
 *
 * Polls /snapshot with afterEvent / afterFoodSeq / afterResourceSeq cursors
 * and merges the incremental deltas into a client-side "frame". The renderer
 * reads this frame directly; React only sees lightweight summary state so
 * 10k agents never trigger re-renders.
 */
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api.ts";
import type { EventRecord, Snapshot, ExperimentInfo } from "../lib/types.ts";

export interface PollFrame {
  snapshot: Snapshot | null;
  experiment: ExperimentInfo | null;
  events: EventRecord[];
  /** last event id seen (cursor) */
  lastEventId: number;
  /** food grid accumulated from terrain + foodChanges (size w*h) */
  foodGrid: Float32Array | null;
  worldWidth: number;
  worldHeight: number;
}

export interface UseSnapshotPollResult {
  frame: PollFrame;
  connected: boolean;
  error: string | null;
  paused: boolean;
}

const DEFAULT_INTERVAL_MS = 250;

export function useSnapshotPoll(
  experimentId: string | null,
  intervalMs: number = DEFAULT_INTERVAL_MS,
): UseSnapshotPollResult {
  const [frame, setFrame] = useState<PollFrame>({
    snapshot: null,
    experiment: null,
    events: [],
    lastEventId: -1,
    foodGrid: null,
    worldWidth: 0,
    worldHeight: 0,
  });
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursors = useRef({ event: -1, food: 0, resource: 0 });
  const eventsRef = useRef<EventRecord[]>([]);
  const foodGridRef = useRef<Float32Array | null>(null);
  const dimensionsRef = useRef({ w: 0, h: 0 });

  useEffect(() => {
    if (!experimentId) return;
    let cancelled = false;

    const tick = async () => {
      try {
        const payload = await api.snapshot(experimentId, {
          afterEvent: cursors.current.event,
          afterFoodSeq: cursors.current.food,
          afterResourceSeq: cursors.current.resource,
        });
        if (cancelled) return;

        // cursor update
        cursors.current.event = payload.snapshot.tick >= 0 ? payload.snapshot.tick : payload.snapshot.day * 1000;
        if (payload.events.length > 0) {
          cursors.current.event = Math.max(cursors.current.event, payload.events[payload.events.length - 1]!.id);
        }
        cursors.current.food = payload.food.foodSeq;
        cursors.current.resource = payload.resources.resourceSeq;

        // merge food changes into the grid
        if (foodGridRef.current) {
          for (const entry of payload.food.entries) {
            for (const [x, y, value] of entry.changes) {
              if (x >= 0 && y >= 0 && x < dimensionsRef.current.w && y < dimensionsRef.current.h) {
                foodGridRef.current[y * dimensionsRef.current.w + x] = value;
              }
            }
          }
        }

        // append events (cap memory)
        const incoming = payload.events;
        const all = eventsRef.current;
        if (incoming.length > 0) {
          all.push(...incoming);
          if (all.length > 1200) {
            const drop = all.length - 800;
            all.splice(0, drop);
          }
        }

        setFrame(() => ({
          snapshot: payload.snapshot,
          experiment: payload.experiment,
          events: [...all],
          lastEventId: cursors.current.event,
          foodGrid: foodGridRef.current,
          worldWidth: dimensionsRef.current.w,
          worldHeight: dimensionsRef.current.h,
        }));
        setConnected(true);
        setError(null);
      } catch (e) {
        if (cancelled) return;
        setError((e as Error).message);
        setConnected(false);
      }
    };

    tick();
    const timer = setInterval(tick, intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [experimentId, intervalMs]);

  // When the world is (re)loaded, initialize the food grid from terrain.
  useEffect(() => {
    if (!experimentId) return;
    let cancelled = false;
    api
      .world(experimentId)
      .then(({ world }) => {
        if (cancelled) return;
        dimensionsRef.current = { w: world.width, h: world.height };
        const grid = new Float32Array(world.width * world.height);
        for (let i = 0; i < grid.length; i++) grid[i] = world.food[i] ?? 0;
        foodGridRef.current = grid;
        setFrame((prev) => ({
          ...prev,
          foodGrid: grid,
          worldWidth: world.width,
          worldHeight: world.height,
        }));
      })
      .catch(() => {
        /* world load failure surfaces via the poll */
      });
    return () => {
      cancelled = true;
    };
  }, [experimentId]);

  return {
    frame,
    connected,
    error,
    paused: frame.experiment ? frame.experiment.status === "paused" : true,
  };
}

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
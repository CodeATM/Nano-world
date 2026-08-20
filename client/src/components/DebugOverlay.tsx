import { useEffect, useState } from "react";
import { getRenderer } from "../world/rendererRegistry.ts";
import type { RendererStats } from "../world/WorldRenderer3D.ts";

function debugEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return localStorage.getItem("artworld.debug") === "1";
  } catch {
    return false;
  }
}

/**
 * DebugOverlay — development-only performance readout (FPS, visible/total
 * entities, zoom). Hidden in production unless `localStorage.artworld.debug`
 * is set to "1". Purely observational; never drives behaviour.
 */
export function DebugOverlay() {
  const [stats, setStats] = useState<RendererStats>({ fps: 0, zoom: 1, visible: 0, total: 0 });
  const [on, setOn] = useState(false);

  useEffect(() => {
    const enabled = debugEnabled();
    setOn(enabled);
    if (!enabled) return;
    const id = window.setInterval(() => {
      const s = getRenderer()?.getStats();
      if (s) setStats(s);
    }, 500);
    return () => window.clearInterval(id);
  }, []);

  if (!on) return null;

  return (
    <div className="pointer-events-none absolute bottom-2 left-2 z-40 rounded-md border border-edge bg-black/50 px-2 py-1 font-mono text-[10px] leading-relaxed text-text-low backdrop-blur-sm">
      <div>FPS {stats.fps}</div>
      <div>
        entities {stats.visible}
        <span className="text-text-low/50">/{stats.total}</span>
      </div>
      <div>zoom {stats.zoom.toFixed(2)}</div>
    </div>
  );
}
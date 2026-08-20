import { useEffect } from "react";
import { useUI } from "./state/uiStore.ts";
import { getRenderer } from "./world/rendererRegistry.ts";
import { useSnapshotPoll } from "./hooks/useSnapshotPoll.ts";
import { useExperiments } from "./hooks/useQueries.ts";
import { WorldCanvas } from "./components/WorldCanvas.tsx";
import { TopBar, MobileStats } from "./components/TopBar.tsx";
import { MapControls } from "./components/MapControls.tsx";
import { LayersPanel } from "./components/LayersPanel.tsx";
import { SimControlBar } from "./components/SimControlBar.tsx";
import { EntityInspector } from "./components/EntityInspector.tsx";
import { SearchPalette } from "./components/SearchPalette.tsx";
import { EventsFeed } from "./components/EventsFeed.tsx";
import { WorldSystemsPanel } from "./components/WorldSystemsPanel.tsx";
import { TimelinePanel } from "./components/TimelinePanel.tsx";
import { ResultsModal } from "./components/ResultsModal.tsx";
import { ExperimentLab } from "./components/ExperimentLab.tsx";
import { DebugOverlay } from "./components/DebugOverlay.tsx";
import { Minimap } from "./components/Minimap.tsx";

function useKeyboardShortcuts(openWorld: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Space toggles play/pause (unless typing in an input).
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const s = useUI.getState();
      if (e.key === " " && !s.searchOpen) {
        e.preventDefault();
        const el = document.querySelector("[data-sim-toggle]") as HTMLButtonElement | null;
        el?.click();
        return;
      }
      // +/- zoom through the live renderer.
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        getRenderer()?.zoomBy(1.25);
        return;
      }
      if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        getRenderer()?.zoomBy(0.8);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openWorld]);
}

export default function App() {
  const experimentId = useUI((s) => s.experimentId);
  const setExperimentId = useUI((s) => s.setExperimentId);
  const setConnected = useUI((s) => s.setConnected);
  const setLastError = useUI((s) => s.setLastError);
  const { data: expData } = useExperiments();

  const { frame, connected, error } = useSnapshotPoll(experimentId, experimentId ? 250 : 0);
  useEffect(() => setConnected(connected), [connected, setConnected]);
  useEffect(() => setLastError(error), [error, setLastError]);

  // Auto-open the inspector when something is selected.
  const selection = useUI((s) => s.selection);
  useEffect(() => {
    if (selection) {
      const s = useUI.getState();
      if (!s.panels.inspector) s.togglePanel("inspector");
    }
  }, [selection]);

  useKeyboardShortcuts(() => {});

  const openWorld = (id: string) => {
    setExperimentId(id);
    useUI.getState().setSelection(null);
    useUI.getState().setFollowAgentId(null);
    useUI.getState().requestRecenter();
    useUI.getState().setUiSpeed(10);
  };

  // Keep a poll going for the experiment list so new/created worlds show up.
  void expData;

  if (!experimentId) {
    return <ExperimentLab onOpen={openWorld} />;
  }

  return (
    <div className="fixed inset-0 z-0 overflow-hidden bg-ink">
      {/* The world IS the application surface — full viewport, chrome floats above. */}
      <WorldCanvas experimentId={experimentId} frame={frame} />

      {/* Chrome — all absolutely positioned, floating over the world. */}
      <TopBar frame={frame} />
      <MobileStats frame={frame} />

      <div className="absolute bottom-20 left-4 z-20">
        <MapControls />
      </div>
      <LayersPanel />

      <div className="pointer-events-none absolute top-16 right-3 z-30 flex flex-col items-end gap-3">
        <EntityInspector frame={frame} />
        <WorldSystemsPanel frame={frame} />
      </div>

      <div className="pointer-events-none absolute right-3 bottom-56 z-20 flex flex-col items-end gap-3">
        <EventsFeed frame={frame} />
        <TimelinePanel experimentId={experimentId} />
      </div>

      <div className="absolute right-3 bottom-2 z-20">
        <Minimap frame={frame} />
      </div>

      <SimControlBar frame={frame} />
      <SearchPalette frame={frame} />
      <ResultsModal experimentId={experimentId} status={frame.experiment?.status} />
      <DebugOverlay />

      {/* Right-side tab rail for panels (desktop). */}
      <RightRail />
    </div>
  );
}

function RightRail() {
  const panels = useUI((s) => s.panels);
  const togglePanel = useUI((s) => s.togglePanel);
  const setSearchOpen = useUI((s) => s.setSearchOpen);

  const tabs = [
    { key: "events" as const, label: "Events" },
    { key: "timeline" as const, label: "Timeline" },
    { key: "systems" as const, label: "Systems" },
  ];

  return (
    <div className="pointer-events-auto absolute top-1/2 right-2 z-20 hidden -translate-y-1/2 flex-col gap-1 rounded-xl border border-edge bg-panel/85 p-1 shadow-xl shadow-black/40 backdrop-blur lg:flex">
      {tabs.map((t) => (
        <button
          key={t.key}
          onClick={() => togglePanel(t.key)}
          className={`rounded-lg px-2 py-1.5 text-[10px] font-medium tracking-wide transition-colors ${
            panels[t.key] ? "bg-accent/20 text-accent" : "text-text-low hover:bg-white/8 hover:text-text-mid"
          }`}
        >
          {t.label}
        </button>
      ))}
      <div className="h-px bg-edge" />
      <button
        onClick={() => setSearchOpen(true)}
        className="rounded-lg px-2 py-1.5 text-[10px] font-medium tracking-wide text-text-low transition-colors hover:bg-white/8 hover:text-text-mid"
      >
        Search
      </button>
    </div>
  );
}
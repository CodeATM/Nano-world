/**
 * uiStore.ts — Zustand store for PURE UI/view state only.
 *
 * No simulation data lives here. The world renderer and the data hooks keep
 * their own copies; this store is what the chrome (panels, controls, camera
 * intent, selection) is drawn from and mutated through.
 */
import { create } from "zustand";

export type LayerKey =
  | "agents"
  | "food"
  | "resources"
  | "settlements"
  | "groups"
  | "conflicts"
  | "weather"
  | "disasters"
  | "drought"
  | "polities"
  | "civilizations"
  | "wars"
  | "infrastructure"
  | "cultures";

export type SelectionKind = "agent" | "settlement" | "group" | "conflict" | "polity" | "civilization" | "war" | "culture";

export interface Selection {
  kind: SelectionKind;
  id: number;
  x: number;
  y: number;
}

export interface PanelVisibility {
  layers: boolean;
  systems: boolean;
  events: boolean;
  timeline: boolean;
  inspector: boolean;
}

interface UIState {
  // experiment lifecycle / connection
  experimentId: string | null;
  setExperimentId: (id: string | null) => void;

  // live connection + cursor position
  connected: boolean;
  setConnected: (v: boolean) => void;
  lastError: string | null;
  setLastError: (e: string | null) => void;

  // selection
  selection: Selection | null;
  setSelection: (s: Selection | null) => void;

  // camera / view intent
  followAgentId: number | null;
  setFollowAgentId: (id: number | null) => void;
  /** Bump counter so the renderer recenters on world load. */
  recenterRequest: number;
  requestRecenter: () => void;

  // layers
  layers: Record<LayerKey, boolean>;
  toggleLayer: (k: LayerKey) => void;

  // panels
  panels: PanelVisibility;
  togglePanel: (k: keyof PanelVisibility) => void;
  closeAllPanels: () => void;

  // sim controls (speed lives on the server; this is just the UI intent)
  uiSpeed: number;
  setUiSpeed: (v: number) => void;

  // search
  searchOpen: boolean;
  setSearchOpen: (v: boolean) => void;
}

const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
  agents: true,
  food: true,
  resources: true,
  settlements: true,
  groups: false,
  conflicts: false,
  weather: false,
  disasters: false,
  drought: false,
  polities: false,
  civilizations: false,
  wars: false,
  infrastructure: false,
  cultures: false,
};

export const useUI = create<UIState>()((set) => ({
  experimentId: null,
  setExperimentId: (id) => set({ experimentId: id }),

  connected: false,
  setConnected: (v) => set({ connected: v }),
  lastError: null,
  setLastError: (e) => set({ lastError: e }),

  selection: null,
  setSelection: (s) => set({ selection: s }),

  followAgentId: null,
  setFollowAgentId: (id) => set({ followAgentId: id }),
  recenterRequest: 0,
  requestRecenter: () => set((s) => ({ recenterRequest: s.recenterRequest + 1 })),

  layers: DEFAULT_LAYERS,
  toggleLayer: (k) =>
    set((s) => ({ layers: { ...s.layers, [k]: !s.layers[k] } })),

  panels: { layers: false, systems: false, events: true, timeline: false, inspector: false },
  togglePanel: (k) =>
    set((s) => ({ panels: { ...s.panels, [k]: !s.panels[k] } })),
  closeAllPanels: () =>
    set((s) => ({ panels: { ...s.panels, layers: false, systems: false, timeline: false, inspector: false } })),

  uiSpeed: 10,
  setUiSpeed: (v) => set({ uiSpeed: v }),

  searchOpen: false,
  setSearchOpen: (v) => set({ searchOpen: v }),
}));
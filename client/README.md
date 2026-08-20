# Artificial World — client

The world explorer UI for the Artificial World simulation. A full-screen,
Google-Maps-style observer built with **React + Vite + Tailwind + Three.js (WebGL)**.
It renders the same simulation the server owns — it never decides outcomes.

```
+------------------------------------------------------------------+
| ◈ Artificial World   D 234 · 09:00   ⏱ 10×   [🔍 search]   ...   |
|                                                                  |
|   ( the world IS the full viewport — chrome floats above it )    |
|                                                                  |
|  [+][−]   [⊕] layers                    ▤ overlay hints          |
|  [◎]      [🔗] follow                                            |
+------------------------------------------------------------+----+
| [⏯] [⏭]  Day 234  •••••••••••••••••••  [Events] [Timeline] [Sys] |
+------------------------------------------------------------------+
```

## Quick start

Requires Node 20+ and a built engine (the repo root `package.json`).

```bash
# 1. Install + build the client
cd client
npm install
npm run build

# 2. Run the server (serves client/dist when present, public/ otherwise)
cd ..
npm start            # → http://localhost:8099

# Development (hot reload, /api proxied to the server)
cd client
npm run dev          # → http://localhost:5173
```

## Scripts

| Script             | What it does                                  |
| ------------------ | --------------------------------------------- |
| `npm run dev`      | Vite dev server, `/api` → `http://127.0.0.1:8099` |
| `npm run build`    | `tsc -b && vite build` → `client/dist`        |
| `npm run typecheck`| TypeScript type-check only                     |
| `npm test`         | Type-check + build (alias of `build`)         |

## How it is organised

```
client/
  vite.config.ts        dev proxy + build (manualChunks: three / react)
  src/
    main.tsx            React entry
    App.tsx             assembly, keyboard shortcuts, panel stacks
    index.css           Tailwind v4 theme (dark "ink" palette, fonts)
    lib/
      types.ts          Server-exact client types (Snapshot, EventType, …)
      api.ts            Typed REST client (relative /api/… URLs)
      spatial.ts        AgentGrid + EntityGrid spatial indexes
      colors.ts         Palettes, labels, terrain/food tint helpers
      format.ts         Number / date formatting
      presets.ts        Experiment presets (classic, booming, dense, …)
    state/
      uiStore.ts        Zustand store — UI-only state (no simulation data)
    hooks/
      useSnapshotPoll.ts  250 ms cursor poll: snapshot + events + food/resource changes
      useQueries.ts        TanStack Query hooks for every server read + commands
    world/
      WorldRenderer3D.ts    Three.js/WebGL renderer (scene, camera, LOD, picking, day/night)
      geo.ts               Renderer-agnostic visual geography (elevation, biomes, rivers, forests)
      coordinateTransform.ts  The single authoritative sim↔world coordinate mapping (§7-8)
      rendererRegistry.ts  Lets chrome (zoom buttons) reach the renderer without prop drilling
    components/
      ui.tsx, TopBar, MapControls, LayersPanel, SimControlBar,
      EntityInspector, SearchPalette, EventsFeed, WorldSystemsPanel,
      TimelinePanel, ResultsModal, ExperimentLab, WorldCanvas, Minimap
```

## The rendering model

- **The world is the application surface.** The Three.js (WebGL) canvas fills
  the viewport (`fixed inset-0`); every control floats above it. On small
  screens the inspector and world-systems panel become bottom sheets.
- **React owns the DOM; WebGL owns the scene.** The canvas is one element; the
  world is a single Three.js `Scene` with instanced meshes. React never renders
  a component per agent.
- **SIMULATION → WORLD STATE → VISUALIZATION ADAPTER → THREE.JS → GPU.** The
  engine stays the single source of truth. `world/geo.ts` is a pure,
  renderer-agnostic adapter that derives the *visual* geography (elevation,
  biomes, rivers, forests, height sampling) from the real `water[]`/`food[]`/
  `resources[]` the engine emits — deterministic and seeded (847291), never
  inventing geography the engine does not have.
- **Real terrain with real elevation.** A heightfield mesh displaces every
  vertex from the adapter's ridged-noise elevation (mountain ranges with rare
  snow peaks), and per-vertex biome colours are baked in (latitude temperature
  + elevation lapse, Whittaker-style smoothstep blends — no rectangular bands).
  Directional + hemisphere lighting shades the relief in real time; food
  changes repaint the affected vertices so the land visibly greens or
  degrades as the simulation runs.
- **3D water & rivers.** The ocean/lakes are a translucent, vertex-waved
  surface shaded by real water depth; rivers are terrain-following ribbons
  (flow accumulation from `geo.ts`) that drain into the real bodies of water.
- **Forests, food fields & rock formations.** Trees are three instanced
  archetypes (pine / broadleaf / round) blended by jitter with per-cell density
  so humid valleys read as thick forest clusters; high-food land cells become
  visible golden field patches; stone resources are instanced rock boulders.
- **Settlements & farms.** Each settlement is a logical cluster: a central
  market/government tower on a plaza square, homes around it, farm sheds on the
  fringe, and farmland plots ringing the settlement whose size and brightness
  track the settlement's actual food availability (food-poor towns shrivel).
  Roads render as a terrain-following network from infrastructure cells.
- **Seamless toroidal world.** The tile has no visible edge: terrain and water
  extend past the sim grid by a wrap margin and all sampling is periodic
  (`wrapCellIndex` / `wrapContinuous` / `wrapMargin` in `coordinateTransform.ts`),
  edge-near content is drawn at its wrapped copies, and the camera target wraps
  when you pan across a border. The simulation's grid remains a hard rectangle —
  the visuals just tile it seamlessly.
- **Living sky.** A field of drifting cloud puffs above the world (periodically
  wrapped like the terrain) whose density, colour and pack tighten when the
  region reports rain/storms; a light rain-streak field falls under weather
  cells and fog thickens in storms. Gated by the *weather* layer toggle.
- **One coordinate system.** All geometry is placed through
  `coordinateTransform.ts` (`simulationToWorld` / `worldToSimulation` /
  `terrainHeightAt`): sim x → world X, sim y → world Z, elevation → world Y,
  world centred on the origin. Terrain sampling is periodic (toroidal). The
  simulation's grid is the single world boundary — the renderer can never show
  anyone outside it.
- **Living world.** People are an instanced mesh driven by the flat agent
  array — positions are smoothly interpolated between 250 ms snapshots and
  tinted by agent state. At overview zoom they are LOD-hidden; zooming in
  reveals them moving across the landscape. Structured events spawn short-lived
  rings/flashes; region/group/conflict/war/civilization/polity overlays and
  weather/disaster/drought markers render as instanced rings keyed to the
  layer toggles.
- **Day/night.** The simulation clock drives smooth sun/hemisphere/fog/clear
  transitions; settlements glow with lights after dark. Night is a clearly
  visible blue twilight (never near-black) so the world keeps its colour even
  at midnight, when new worlds start.
- **Camera.** An aerial perspective camera with orbit/pan/zoom-toward-cursor
  and damping; fit-world recenter; agent follow; zoom clamps so the fit
  overview is the "1×" floor. Selection uses a `THREE.Raycaster` against the
  instanced people/buildings/terrain (O(1) instanced hits).
- **Performance.** Instanced geometry, geometry+material reuse, frustum culling,
  LOD gates (trees/people by camera distance), and a render loop that never
  touches React — the loop only reads snapshot buffers and updates matrices.
- **Minimap.** A 2D bottom-right overview shows the terrain/water bitmap,
  settlement dots and the camera's visible footprint; clicking or dragging
  moves the camera.
- **Debug overlay** (`DebugOverlay.tsx`) reports FPS / visible / total
  entities / zoom — shown in dev, or in production when
  `localStorage.artworld.debug === "1"`.

## Data flow

The server is always authoritative:

```
poll (250 ms) ──▶ /api/experiments/:id/snapshot?afterEvent&afterFoodSeq&afterResourceSeq
                      └─▶ snapshot + new events + food changes + resource changes
render ──▶ setSnapshot() ──▶ update people/settlements/overlays/roads/food repaint
interact ──▶ /agent/:id · /civilizations · /polities · /wars · /cultures · /results · …
command ──▶ POST /start|pause|step|speed|config  (observer commands only)
```

## Production build

`npm run build` emits `client/dist`. The server (`server.ts`) prefers
`client/dist` and falls back to the V1 `public/` viewer, so the old lab
keeps working on any checkout that has not built the client.

## Keyboard shortcuts

| Key     | Action                          |
| ------- | ------------------------------- |
| `Space` | Toggle play / pause             |
| `⌘/Ctrl K` | Open search palette          |
| `Esc`   | Close the search / results modal |
| `+ / −` | Zoom in / out                   |
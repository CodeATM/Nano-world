/**
 * WorldRenderer3D — GPU (WebGL) world renderer built on Three.js.
 *
 * Replaces the old PixiJS 2D/2.5D renderer. The public surface is identical
 * (setWorld / setSnapshot / setEvents / setLayers / setSelection /
 * setFollowAgentId / requestRecenter / zoomBy / setTimeOfDay / getStats /
 * dispose) so the React shell, renderer registry, MapControls and DebugOverlay
 * keep working unchanged.
 *
 * Nothing here mutates simulation state; it only visualizes it. The engine
 * stays the single source of truth; this class derives *visual* geography via
 * geo.ts (deterministic, seeded, and always consistent with the real
 * water[]/food[]/resources[] the engine emits).
 *
 * Coordinate convention: the simulation speaks in cell coordinates (0..w-1,
 * 0..h-1); the 3D scene speaks in world units centred on the origin. Every
 * boundary crossing converts explicitly (see cellToWorld / toCell).
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * mergeGeometries requires every part to be indexed or none. Primitives differ
 * (Box/Cone/Sphere are indexed, Icosahedron/Polyhedron are not in r185), so
 * normalise all parts to non-indexed first — safe and version-proof.
 */
function mergeGeoms(...parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts.map((p) => p.toNonIndexed()))!;
}
import type { Snapshot, TerrainWorld, EventRecord } from "../lib/types.ts";
import { AGENT_FLAG } from "../lib/types.ts";
import {
  buildGeo,
  biomeColor,
  cellHeight,
  cellToWorld,
  heightAt,
  type GeoModel,
  type RGB,
} from "./geo.ts";
import { wrapCellIndex, wrapContinuous, wrapMargin } from "./coordinateTransform.ts";

export interface RendererCallbacks {
  onPick: (
    kind: "agent" | "settlement" | "group" | "conflict" | "polity" | "civilization" | "war" | "culture",
    id: number,
    x: number,
    y: number,
  ) => void;
}

export interface RendererOptions {
  container: HTMLElement;
  callbacks: RendererCallbacks;
}

export interface RendererStats {
  fps: number;
  zoom: number;
  visible: number;
  total: number;
}

const MAX_PEOPLE = 6000;
const MAX_TREES = 12000;
const MAX_FX_RINGS = 40;
const MAX_LINES = 14;
const CLOUDS = 360;
const RAIN_STREAKS = 1400;
const SNAP_LERP_MS = 260;

const PALETTE = {
  forest: 0x2e6b2a,
  river: 0x4d9ec6,
  road: 0x6e6458,
  building: 0xd9c9a8,
  buildingRoof: 0xa45a33,
  buildingStone: 0x9a9184,
  light: 0xffd27a,
  field: 0xd9b45a,
  rock: 0x9a948a,
} as const;

const WATER_SHALLOW: RGB = [0.36, 0.56, 0.66];
const WATER_DEEP: RGB = [0.08, 0.24, 0.4];
const WATER_BED: RGB = [0.22, 0.28, 0.26];

// person tint by agent state code (mirrors the 2D colour legend)
const STATE_COLORS = new Map<number, THREE.Color>([
  [0, new THREE.Color(0x555555)], // dead
  [1, new THREE.Color(0xf2b134)], // wander
  [2, new THREE.Color(0x56d364)], // seek food
  [3, new THREE.Color(0x7ee787)], // eat
  [4, new THREE.Color(0x9aa3ad)], // rest
  [5, new THREE.Color(0x58a6ff)], // follow parent
  [6, new THREE.Color(0xbc8cff)], // with family
  [7, new THREE.Color(0xd2a8ff)], // gather
  [8, new THREE.Color(0xff7b72)], // travel
  [9, new THREE.Color(0xffa657)], // trade
]);

const OVERLAY_COLORS: Record<string, number> = {
  groups: 0x8b5cf6,
  conflicts: 0xef4444,
  polities: 0x38bdf8,
  civilizations: 0xfbbf24,
  wars: 0xf87171,
  cultures: 0x34d399,
  weather: 0x60a5fa,
  disasters: 0xf97316,
  drought: 0xb45309,
};

const EVENT_RING_COLORS: Record<string, number> = {
  birth: 0x7ee787,
  death: 0xff7b72,
  partnership: 0xf472b6,
  sick: 0xc084fc,
  recovered: 0x7ee787,
  resource_discovered: 0xfde68a,
  resource_gathered: 0xfde68a,
  resource_depleted: 0xa8a29e,
  agent_migrated: 0x60a5fa,
  trade_completed: 0x60a5fa,
  settlement_detected: 0xfbbf24,
  settlement_dissolved: 0xfb923c,
  group_formed: 0x8b5cf6,
  group_dissolved: 0x8b5cf6,
  group_split: 0x8b5cf6,
  group_merged: 0x8b5cf6,
  territory_expanded: 0xfbbf24,
  territory_lost: 0xfb923c,
  conflict_started: 0xef4444,
  conflict_escalated: 0xf87171,
  conflict_casualty: 0xef4444,
  conflict_resolved: 0x34d399,
  knowledge_discovered: 0x22d3ee,
  technology_developed: 0x22d3ee,
};

interface Settling {
  id: number;
  x: number;
  y: number;
  pop: number;
  center: THREE.Vector3;
  radius: number;
  count: number;
}

interface Tween {
  active: boolean;
  t0: number;
  dur: number;
  fromDist: number;
  toDist: number;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromPolar: number;
  toPolar: number;
}

interface FxRing {
  mesh: THREE.Mesh;
  active: boolean;
  born: number;
  life: number;
  from: number;
  to: number;
  color: THREE.Color;
}

interface FxLine {
  mesh: THREE.Mesh;
  active: boolean;
  born: number;
  life: number;
}

interface Overlay {
  mesh: THREE.InstancedMesh;
}

export class WorldRenderer3D {
  private opts: RendererOptions;
  private gl: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private clock = new THREE.Clock();
  private raf = 0;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;

  private geo: GeoModel | null = null;
  private worldDiag = 10;
  /** Toroidal wrap margin (world units) — terrain/water extend past the sim grid by this. */
  private wrapM = 0;

  // scene objects
  private terrain: THREE.Mesh | null = null;
  private terrainGeom: THREE.BufferGeometry | null = null;
  private water: THREE.Mesh | null = null;
  private waterGeom: THREE.BufferGeometry | null = null;
  private waterBase: Float32Array | null = null;
  private rivers: THREE.Mesh | null = null;
  private roads: THREE.Mesh | null = null;
  private trees: THREE.InstancedMesh | null = null;
  private treeMeshes: THREE.InstancedMesh[] = [];
  private foodFields: THREE.InstancedMesh | null = null;
  private rocks: THREE.InstancedMesh | null = null;
  private buildings: THREE.InstancedMesh | null = null;
  private people: THREE.InstancedMesh | null = null;
  private lights: THREE.InstancedMesh | null = null;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;

  private overlays = new Map<string, Overlay>();
  private fxRings: FxRing[] = [];
  private fxLines: FxLine[] = [];
  private selectionRing: THREE.Mesh | null = null;

  // weather (V1.5 living sky): drifting cloud field + rain streaks over storms
  private clouds: THREE.InstancedMesh | null = null;
  private cloudInsts: { x: number; z: number; y: number; s: number; speed: number; phase: number; dark: boolean }[] = [];
  private rain: THREE.InstancedMesh | null = null;
  private rainInsts: { x: number; z: number; y: number; h: number; phase: number }[] = [];
  private weatherActive = false;
  private weatherFog = 0;

  private layerVisibility: Record<string, boolean> = {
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
  private selection: { kind: string; id: number; x: number; y: number } | null = null;
  private followAgentId: number | null = null;
  private recenter = false;
  private tween: Tween | null = null;

  private settlements: Settling[] = [];
  private buildingOwner: Int32Array | null = null;
  private coreBuildings: THREE.InstancedMesh | null = null;
  private farmSheds: THREE.InstancedMesh | null = null;
  private farmFields: THREE.InstancedMesh | null = null;
  private prevAgents: Float32Array | null = null;
  private curAgents: Float32Array | null = null;
  private agentColors: Float32Array | null = null;
  private lastSnapAt = 0;
  private agentCount = 0;
  private lastEventId = -1;

  private timeOfDay = 12;
  private sunAz = 0.7;
  private lastT = 0;
  private fps = 60;
  private statsVisible = 0;
  private statsTotal = 0;
  private reducedMotion = false;
  private minimap: { width: number; height: number; rgb: Uint8Array } | null = null;

  constructor(opts: RendererOptions) {
    this.opts = opts;
    try {
      this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch {
      this.reducedMotion = false;
    }

    const container = opts.container;

    this.gl = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.gl.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFSoftShadowMap;
    const el = this.gl.domElement;
    el.style.position = "absolute";
    el.style.inset = "0";
    el.style.width = "100%";
    el.style.height = "100%";
    el.style.touchAction = "none";
    container.appendChild(el);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xbdd4e6, 20, 140);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 3000);
    this.camera.position.set(0, 34, 34);

    this.controls = new OrbitControls(this.camera, el);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.zoomToCursor = true;
    this.controls.screenSpacePanning = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.09;
    this.controls.minDistance = 4;
    this.controls.maxDistance = 400;
    this.controls.target.set(0, 0, 0);

    // lights
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.camera.left = -100;
    this.sun.shadow.camera.right = 100;
    this.sun.shadow.camera.top = 100;
    this.sun.shadow.camera.bottom = -100;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 600;
    this.sun.shadow.camera.updateProjectionMatrix();
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x6b7a5e, 0.85);
    this.scene.add(this.hemi);

    this.resizeObserver = new ResizeObserver(() => this.onResize());
    this.resizeObserver.observe(container);
    this.onResize();

    this.gl.domElement.addEventListener("pointerdown", this.onPointerDown);
    this.gl.domElement.addEventListener("pointerup", this.onPointerUp);
    this.gl.domElement.addEventListener("pointermove", this.onPointerMove);
    window.addEventListener("resize", this.onResize);

    this.clock.start();
    this.lastT = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---------------------------------------------------------------- world ----

  setWorld(world: TerrainWorld): void {
    this.geo = buildGeo(world);
    const w = world.width;
    const h = world.height;
    this.worldDiag = Math.hypot(w, h);
    this.wrapM = wrapMargin(this.geo);
    this.controls.maxDistance = this.worldDiag * 2.6;
    this.buildTerrain();
    this.buildWater();
    this.buildRivers();
    this.buildTrees();
    this.buildFoodFields();
    this.buildRocks();
    this.buildLightsMesh();
    this.buildWeather();
    this.setupOverlays();
    this.buildMinimap();
    this.fxRings = [];
    this.fxLines = [];
    this.controls.target.set(0, 0, 0);
    this.tween = null;
    this.recenter = true;
  }

  setSnapshot(snapshot: Snapshot): void {
    if (!this.geo) return;
    const now = performance.now();
    const agents = snapshot.agents;
    const n = agents.length;

    if (!this.curAgents) {
      const cap = Math.min(n, MAX_PEOPLE * 3);
      this.prevAgents = new Float32Array(cap);
      this.curAgents = new Float32Array(cap);
      this.agentColors = new Float32Array(cap / 3);
      this.prevAgents.set(agents.slice(0, cap));
      this.curAgents.set(agents.slice(0, cap));
      this.agentCount = cap / 3;
      this.lastSnapAt = now;
    } else {
      this.prevAgents!.set(this.curAgents!);
      const cap = Math.min(n, this.curAgents!.length);
      this.curAgents!.set(agents.slice(0, cap));
      this.lastSnapAt = now;
    }

    const colors = this.agentColors!;
    for (let i = 0; i < this.agentCount; i++) {
      const flags = agents[i * 3 + 2] ?? 0;
      const state = (flags & AGENT_FLAG.stateMask) >> AGENT_FLAG.stateShift;
      const c = STATE_COLORS.get(state) ?? STATE_COLORS.get(1)!;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }

    this.updateSettlements(snapshot.settlements);
    this.updateOverlays(snapshot);
    this.updateRoads(snapshot.infrastructure);
    this.updateFood(snapshot.foodChanges);
    this.updateWeather(snapshot);
  }

  setEvents(events: EventRecord[]): void {
    if (!this.geo) return;
    for (const ev of events) {
      if (ev.id <= this.lastEventId) continue;
      this.spawnEventFx(ev);
    }
    if (events.length) this.lastEventId = events[events.length - 1]!.id;
  }

  setLayers(visibility: Record<string, boolean>): void {
    this.layerVisibility = { ...this.layerVisibility, ...visibility };
    this.applyVisibility();
  }

  setSelection(sel: { kind: string; id: number; x: number; y: number } | null): void {
    this.selection = sel;
    this.updateSelectionRing();
  }

  setFollowAgentId(id: number | null): void {
    this.followAgentId = id;
  }

  requestRecenter(): void {
    this.recenter = true;
  }

  zoomBy(factor: number): void {
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const dist = this.camera.position.distanceTo(this.controls.target);
    const nd = THREE.MathUtils.clamp(dist / factor, this.controls.minDistance, this.controls.maxDistance);
    this.camera.position.copy(this.controls.target).addScaledVector(dir, nd);
  }

  setTimeOfDay(hour: number): void {
    this.timeOfDay = hour;
  }

  getStats(): RendererStats {
    return { fps: Math.round(this.fps), zoom: this.zoomValue(), visible: this.statsVisible, total: this.statsTotal };
  }

  /** Minimap bitmap (RGB per cell) for the bottom-right overview. */
  getMinimap(): { width: number; height: number; rgb: Uint8Array } | null {
    return this.minimap;
  }

  /** Visible ground footprint in cell coords (for the minimap viewport rect). */
  getCameraRect(): { x0: number; z0: number; x1: number; z1: number } | null {
    const geo = this.geo;
    if (!geo) return null;
    const raycaster = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const ndc = new THREE.Vector2();
    const hit = new THREE.Vector3();
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      ndc.set(u * 2 - 1, -(v * 2 - 1));
      raycaster.setFromCamera(ndc, this.camera);
      if (raycaster.ray.intersectPlane(plane, hit)) {
        x0 = Math.min(x0, hit.x);
        z0 = Math.min(z0, hit.z);
        x1 = Math.max(x1, hit.x);
        z1 = Math.max(z1, hit.z);
      }
    }
    if (!Number.isFinite(x0)) return null;
    const [cx0, cz0] = worldToCell(geo, x0, z0);
    const [cx1, cz1] = worldToCell(geo, x1, z1);
    return {
      x0: Math.max(0, Math.min(geo.width - 1, cx0)),
      z0: Math.max(0, Math.min(geo.height - 1, cz0)),
      x1: Math.max(0, Math.min(geo.width - 1, cx1)),
      z1: Math.max(0, Math.min(geo.height - 1, cz1)),
    };
  }

  /** Move the camera target to a cell without changing zoom. */
  panTo(cellX: number, cellY: number): void {
    const geo = this.geo;
    if (!geo) return;
    const [wx, wz] = cellToWorld(geo, cellX, cellY);
    this.controls.target.set(wx, heightAt(geo, wx, wz), wz);
    this.tween = null;
    this.recenter = false;
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver?.disconnect();
    window.removeEventListener("resize", this.onResize);
    this.gl.domElement.removeEventListener("pointerdown", this.onPointerDown);
    this.gl.domElement.removeEventListener("pointerup", this.onPointerUp);
    this.gl.domElement.removeEventListener("pointermove", this.onPointerMove);
    this.controls.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else mat?.dispose();
    });
    this.gl.dispose();
    this.gl.domElement.remove();
  }

  // ---------------------------------------------------------------- terrain --

  private buildMinimap(): void {
    const geo = this.geo;
    if (!geo) return;
    const w = geo.width;
    const h = geo.height;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      let col: RGB;
      if (geo.water[i]) {
        const t = Math.min(1, (geo.waterDepth[i] ?? 0) / 3.2);
        col = [
          WATER_SHALLOW[0] + (WATER_DEEP[0] - WATER_SHALLOW[0]) * t,
          WATER_SHALLOW[1] + (WATER_DEEP[1] - WATER_SHALLOW[1]) * t,
          WATER_SHALLOW[2] + (WATER_DEEP[2] - WATER_SHALLOW[2]) * t,
        ];
      } else {
        col = biomeColorAt(geo, i);
      }
      rgb[i * 3] = Math.round(col[0] * 255);
      rgb[i * 3 + 1] = Math.round(col[1] * 255);
      rgb[i * 3 + 2] = Math.round(col[2] * 255);
    }
    this.minimap = { width: w, height: h, rgb };
  }

  private buildTerrain(): void {
    const geo = this.geo!;
    const M = this.wrapM;
    const w = geo.width;
    const h = geo.height;
    const vertsW = w + 2 * M + 1;
    const vertsH = h + 2 * M + 1;
    const positions = new Float32Array(vertsW * vertsH * 3);
    const colors = new Float32Array(vertsW * vertsH * 3);
    const indices: number[] = [];

    // The mesh spans the simulation grid PLUS the wrap margin on every side.
    // All sampling wraps, so the strip beyond an edge is the seamless periodic
    // continuation of the world — no visible border, no rectangle in a void.
    for (let r = 0; r < vertsH; r++) {
      for (let c = 0; c < vertsW; c++) {
        const vi = r * vertsW + c;
        const x = c - M - w / 2;
        const z = r - M - h / 2;
        const col = avgColorAround(geo, r - M, c - M);
        positions[vi * 3] = x;
        positions[vi * 3 + 1] = avgHeightAround(geo, r - M, c - M);
        positions[vi * 3 + 2] = z;
        colors[vi * 3] = col[0];
        colors[vi * 3 + 1] = col[1];
        colors[vi * 3 + 2] = col[2];
      }
    }

    for (let r = 0; r < vertsH - 1; r++) {
      for (let c = 0; c < vertsW - 1; c++) {
        const a = r * vertsW + c;
        const b = a + 1;
        const d = (r + 1) * vertsW + c;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.receiveShadow = true;
    mesh.name = "terrain";
    this.terrainGeom?.dispose();
    (this.terrain?.material as THREE.Material | undefined)?.dispose();
    this.terrain?.removeFromParent();
    this.terrain = mesh;
    this.terrainGeom = geom;
    this.scene.add(mesh);
  }

  private updateFood(changes: [number, number, number][]): void {
    const geo = this.geo;
    const geom = this.terrainGeom;
    if (!geo || !geom) return;
    const M = this.wrapM;
    const w = geo.width;
    const h = geo.height;
    const vertsW = w + 2 * M + 1;
    const colorAttr = geom.getAttribute("color") as THREE.BufferAttribute;
    const colorArr = colorAttr.array as Float32Array;
    const rowsFor = (cy: number): number[] => {
      const rows = [cy + M];
      if (cy <= M) rows.push(cy + M + h);
      if (cy >= h - M) rows.push(cy + M - h);
      return rows;
    };
    const colsFor = (cx: number): number[] => {
      const cols = [cx + M];
      if (cx <= M) cols.push(cx + M + w);
      if (cx >= w - M) cols.push(cx + M - w);
      return cols;
    };
    for (const ch of changes) {
      const x = ch[0];
      const y = ch[1];
      const food = ch[2];
      if (x < 0 || y < 0 || x >= geo.width || y >= geo.height) continue;
      geo.food[y * w + x] = food;
      const seen = new Set<number>();
      for (const dy of [0, 1]) {
        for (const dx of [0, 1]) {
          for (const gr of rowsFor(y + dy)) {
            for (const gc of colsFor(x + dx)) {
              seen.add(gr * vertsW + gc);
            }
          }
        }
      }
      for (const vi of seen) {
        const gr = Math.floor(vi / vertsW);
        const gc = vi - gr * vertsW;
        const col = avgColorAround(geo, gr - M, gc - M);
        colorArr[vi * 3] = col[0];
        colorArr[vi * 3 + 1] = col[1];
        colorArr[vi * 3 + 2] = col[2];
      }
    }
    colorAttr.needsUpdate = true;
  }

  // ---------------------------------------------------------------- water ----

  private buildWater(): void {
    const geo = this.geo!;
    const w = geo.width;
    const h = geo.height;
    const M = this.wrapM;
    const seg = Math.min(96, Math.max(32, Math.round(Math.max(w, h) / 2)));
    const geom = new THREE.PlaneGeometry(w + 2 * M, h + 2 * M, seg, seg);
    geom.rotateX(-Math.PI / 2);

    const count = (geom.attributes.position as THREE.BufferAttribute).count;
    const colors = new Float32Array(count * 3);
    const wpos = geom.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < count; i++) {
      const x = wpos.getX(i);
      const z = wpos.getZ(i);
      const depth = waterDepthAt(geo, x, z);
      const t = Math.min(1, depth / 3.2);
      colors[i * 3] = WATER_SHALLOW[0] + (WATER_DEEP[0] - WATER_SHALLOW[0]) * t;
      colors[i * 3 + 1] = WATER_SHALLOW[1] + (WATER_DEEP[1] - WATER_SHALLOW[1]) * t;
      colors[i * 3 + 2] = WATER_SHALLOW[2] + (WATER_DEEP[2] - WATER_SHALLOW[2]) * t;
    }
    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.86,
      roughness: 0.08,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.y = this.geo!.waterLevel;
    mesh.renderOrder = 1;

    this.waterBase = new Float32Array((geom.attributes.position as THREE.BufferAttribute).array as Float32Array);

    this.waterGeom?.dispose();
    (this.water?.material as THREE.Material | undefined)?.dispose();
    this.water?.removeFromParent();
    this.water = mesh;
    this.waterGeom = geom;
    this.scene.add(mesh);
  }

  private animateWater(t: number): void {
    if (!this.water || !this.waterGeom || !this.waterBase) return;
    const pos = this.waterGeom.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const base = this.waterBase;
    for (let i = 0; i < pos.count; i++) {
      const bx = base[i * 3] ?? 0;
      const bz = base[i * 3 + 2] ?? 0;
      arr[i * 3 + 1] = Math.sin(bx * 0.5 + t * 1.1) * Math.cos(bz * 0.4 + t * 0.8) * 0.06;
    }
    pos.needsUpdate = true;
  }

  private buildRivers(): void {
    const geo = this.geo!;
    this.rivers?.removeFromParent();
    (this.rivers?.material as THREE.Material | undefined)?.dispose();
    this.rivers?.geometry.dispose();
    this.rivers = null;
    if (!geo.rivers.length) return;
    const data = ribbonsFromSegments(geo, geo.rivers, 0.34);
    if (!data) return;
    this.rivers = makeRibbonMesh(data, PALETTE.river, 0.95, false);
    this.rivers.renderOrder = 2;
    this.rivers.name = "rivers";
    this.scene.add(this.rivers);
  }

  private updateRoads(infra: [number, number, number][]): void {
    this.roads?.removeFromParent();
    (this.roads?.material as THREE.Material | undefined)?.dispose();
    this.roads?.geometry.dispose();
    this.roads = null;
    const geo = this.geo;
    if (!geo) return;
    const cells = infra.filter((r) => r[0] === 0);
    if (!cells.length) return;
    const positions: number[] = [];
    const indices: number[] = [];
    let vi = 0;
    const size = 0.55;
    for (const c of cells) {
      const [wx, wz] = cellToWorld(geo, c[1]!, c[2]!);
      const h = Math.max(geo.waterLevel + 0.05, heightAt(geo, wx, wz));
      for (const [ox, oz] of tilePlacements(geo, wx, wz)) {
        const x0 = ox - size / 2;
        const x1 = ox + size / 2;
        const z0 = oz - size / 2;
        const z1 = oz + size / 2;
        positions.push(x0, h, z0, x1, h, z0, x0, h, z1, x1, h, z1);
        indices.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
        vi += 4;
      }
    }
    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geom.setIndex(indices);
    geom.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: PALETTE.road, roughness: 0.95, metalness: 0 });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.renderOrder = 2;
    mesh.name = "roads";
    this.roads = mesh;
    this.scene.add(mesh);
    this.roads.visible = this.layerVisibility.infrastructure === true;
  }

  // ---------------------------------------------------------------- entities

  private buildTrees(): void {
    const geo = this.geo!;
    const cells = geo.forestCells.slice(0, MAX_TREES);
    for (const m of this.treeMeshes) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    }
    this.treeMeshes = [];
    this.trees = null;
    if (!cells.length) return;

    // Three tree archetypes (pine, broadleaf, round canopy). Blending them by
    // jitter gives natural variety; density d drives how many trunks share a
    // cell, so humid valleys read as thick forest clusters.
    const pine = new THREE.BufferGeometry();
    {
      const trunk = new THREE.BoxGeometry(0.14, 0.6, 0.14);
      trunk.translate(0, 0.3, 0);
      const c1 = new THREE.ConeGeometry(0.5, 0.7, 7);
      c1.translate(0, 0.85, 0);
      const c2 = new THREE.ConeGeometry(0.38, 0.55, 7);
      c2.translate(0, 1.35, 0);
      const c3 = new THREE.ConeGeometry(0.26, 0.45, 7);
      c3.translate(0, 1.8, 0);
      pine.copy(mergeGeoms(trunk, c1, c2, c3));
      trunk.dispose(); c1.dispose(); c2.dispose(); c3.dispose();
    }
    const broadleaf = new THREE.BufferGeometry();
    {
      const trunk = new THREE.BoxGeometry(0.18, 0.6, 0.18);
      trunk.translate(0, 0.3, 0);
      const canopy = new THREE.IcosahedronGeometry(0.72, 1);
      canopy.translate(0, 1.45, 0);
      broadleaf.copy(mergeGeoms(trunk, canopy));
      trunk.dispose(); canopy.dispose();
    }
    const round = new THREE.BufferGeometry();
    {
      const trunk = new THREE.BoxGeometry(0.14, 0.5, 0.14);
      trunk.translate(0, 0.25, 0);
      const sphere = new THREE.SphereGeometry(0.62, 7, 5);
      sphere.scale(1, 0.82, 1);
      sphere.translate(0, 1.15, 0);
      round.copy(mergeGeoms(trunk, sphere));
      trunk.dispose(); sphere.dispose();
    }

    const shapes = [
      { geo: pine, base: PALETTE.forest, name: "trees-pine" },
      { geo: broadleaf, base: 0x3a7d34, name: "trees-broadleaf" },
      { geo: round, base: 0x2f7a3d, name: "trees-round" },
    ];
    const perShapeCap = Math.min(Math.ceil((cells.length * 4) / shapes.length), 4000);
    const meshes: THREE.InstancedMesh[] = [];
    for (const sh of shapes) {
      const mat = new THREE.MeshStandardMaterial({ color: sh.base, roughness: 1, metalness: 0 });
      const mesh = new THREE.InstancedMesh(sh.geo, mat, perShapeCap);
      mesh.castShadow = true;
      mesh.name = sh.name;
      mesh.visible = this.layerVisibility.food === true;
      this.scene.add(mesh);
      meshes.push(mesh);
    }
    this.treeMeshes = meshes;

    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler();
    const col = new THREE.Color();
    const counts = meshes.map(() => 0);
    for (const c of cells) {
      const [wx, wz] = cellToWorld(geo, c.x, c.y);
      const trunks = 1 + Math.min(3, Math.floor(c.d * 3.2 + (hash01(c.x + c.y * 7, geo.seed + 33) < 0.3 ? 1 : 0)));
      for (let k = 0; k < trunks; k++) {
        const hk = hash01(c.x * 11 + c.y * 3 + k * 101, geo.seed + 2);
        const px = wx + (hk - 0.5) * 0.85;
        const pz = wz + (hash01(c.x * 3 + c.y * 11 + k * 53, geo.seed + 3) - 0.5) * 0.85;
        const py = heightAt(geo, px, pz);
        if (py < geo.waterLevel + 0.05) continue;
        const si = Math.floor(hash01(c.x + c.y * 5, geo.seed + 4 + k) * shapes.length);
        const mesh = meshes[si]!;
        if (counts[si]! >= perShapeCap) continue;
        euler.set(0, hash01(c.x, c.y + 9 + k) * Math.PI * 2, 0);
        quat.setFromEuler(euler);
        const s = (0.7 + c.s * 1.1) * (0.85 + hk * 0.45);
        scale.set(s, s * (0.8 + c.s * 0.55), s);
        col.setHex(shapes[si]!.base).multiplyScalar(0.82 + hk * 0.36);
        for (const [ox, oz] of tilePlacements(geo, px, pz)) {
          pos.set(ox, py - 0.02, oz);
          m4.compose(pos, quat, scale);
          const n = counts[si]!;
          if (n < mesh.count) {
            mesh.setMatrixAt(n, m4);
            mesh.setColorAt(n, col);
            counts[si] = n + 1;
          }
        }
      }
    }
    for (let i = 0; i < meshes.length; i++) {
      const m = meshes[i]!;
      m.count = counts[i]!;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    this.trees = meshes[0] ?? null;
    this.applyVisibility();
  }

  /**
   * Visible food: flat golden "field" patches on land cells that hold a
   * meaningful amount of food, so food is a place on the map, not just a
   * statistic (V1 Final spec §19-21).
   */
  private buildFoodFields(): void {
    const geo = this.geo!;
    this.foodFields?.removeFromParent();
    (this.foodFields?.material as THREE.Material | undefined)?.dispose();
    this.foodFields?.geometry.dispose();
    this.foodFields = null;
    const w = geo.width;
    const h = geo.height;
    const cells: { x: number; y: number; s: number }[] = [];
    const foodMax = Math.max(1, geo.foodMax);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (geo.water[i]) continue;
        const food = geo.food[i] ?? 0;
        if (food >= foodMax * 0.4) {
          cells.push({ x, y, s: hash01(x * 3 + y * 5, geo.seed + 41) });
        }
      }
    }
    if (!cells.length) return;
    const cap = Math.min(cells.length * 4, 12000);
    const patch = new THREE.BoxGeometry(0.82, 0.12, 0.82);
    const mat = new THREE.MeshStandardMaterial({
      color: PALETTE.field,
      roughness: 1,
      metalness: 0,
    });
    const mesh = new THREE.InstancedMesh(patch, mat, cap);
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const col = new THREE.Color();
    let n = 0;
    for (const c of cells) {
      const [wx, wz] = cellToWorld(geo, c.x, c.y);
      const py = heightAt(geo, wx, wz);
      if (py < geo.waterLevel + 0.1) continue;
      const s = 0.8 + c.s * 0.5;
      scale.set(s, 1, s);
      quat.identity();
      col.setHex(PALETTE.field).multiplyScalar(0.9 + c.s * 0.2);
      for (const [ox, oz] of tilePlacements(geo, wx, wz)) {
        pos.set(ox, py + 0.04, oz);
        m4.compose(pos, quat, scale);
        if (n < mesh.count) {
          mesh.setMatrixAt(n, m4);
          mesh.setColorAt(n, col);
          n++;
        }
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.receiveShadow = true;
    mesh.name = "foodFields";
    this.foodFields = mesh;
    this.scene.add(mesh);
    this.applyVisibility();
  }

  /** Stone resource patches become visible rock formations on the terrain. */
  private buildRocks(): void {
    const geo = this.geo!;
    this.rocks?.removeFromParent();
    (this.rocks?.material as THREE.Material | undefined)?.dispose();
    this.rocks?.geometry.dispose();
    this.rocks = null;
    const w = geo.width;
    const h = geo.height;
    const cells: { x: number; y: number; s: number }[] = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (geo.water[i]) continue;
        if (geo.resourceMask[i] === 2) {
          cells.push({ x, y, s: hash01(x * 7 + y * 11, geo.seed + 53) });
        }
      }
    }
    if (!cells.length) return;
    const cap = Math.min(cells.length * 4, 6000);
    const boulder = new THREE.IcosahedronGeometry(0.5, 0);
    const mat = new THREE.MeshStandardMaterial({
      color: PALETTE.rock,
      roughness: 0.95,
      metalness: 0.05,
    });
    const mesh = new THREE.InstancedMesh(boulder, mat, cap);
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scale = new THREE.Vector3();
    const col = new THREE.Color();
    let n = 0;
    for (const c of cells) {
      const [wx, wz] = cellToWorld(geo, c.x, c.y);
      const px = wx + (hash01(c.x * 17, geo.seed + 3) - 0.5) * 0.8;
      const pz = wz + (hash01(c.y * 23, geo.seed + 5) - 0.5) * 0.8;
      const py = heightAt(geo, px, pz);
      if (py < geo.waterLevel + 0.1) continue;
      euler.set(
        (hash01(c.x, c.y) - 0.5) * 0.6,
        hash01(c.x + 3, c.y + 5) * Math.PI * 2,
        (hash01(c.x + 7, c.y + 9) - 0.5) * 0.6,
      );
      quat.setFromEuler(euler);
      const s = 0.45 + c.s * 0.8;
      scale.set(s, s * (0.6 + c.s * 0.4), s);
      col.setHex(PALETTE.rock).multiplyScalar(0.85 + c.s * 0.25);
      for (const [ox, oz] of tilePlacements(geo, px, pz)) {
        pos.set(ox, py + 0.25, oz);
        m4.compose(pos, quat, scale);
        if (n < mesh.count) {
          mesh.setMatrixAt(n, m4);
          mesh.setColorAt(n, col);
          n++;
        }
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = "rocks";
    this.rocks = mesh;
    this.scene.add(mesh);
    this.applyVisibility();
  }

  private updateSettlements(list: [number, number, number, number][]): void {
    const geo = this.geo;
    if (!geo) return;
    this.settlements = list.map(([id, x, y, pop]) => {
      const [wx, wz] = cellToWorld(geo, x, y);
      const radius = THREE.MathUtils.clamp(2.2 + Math.sqrt(pop) * 0.45, 2.5, 15);
      const count = Math.min(90, Math.max(4, Math.round(pop / 14) + 2));
      return { id, x, y, pop, center: new THREE.Vector3(wx, heightAt(geo, wx, wz), wz), radius, count };
    });
    this.buildBuildings();
  }

  private buildBuildings(): void {
    const geo = this.geo;
    if (!geo) return;
    const drop = (m: THREE.InstancedMesh | null) => {
      if (!m) return;
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    };
    drop(this.buildings);
    drop(this.coreBuildings);
    drop(this.farmSheds);
    drop(this.farmFields);
    this.buildings = null;
    this.coreBuildings = null;
    this.farmSheds = null;
    this.farmFields = null;
    let total = 0;
    for (const s of this.settlements) total += s.count;
    if (!total) return;

    const w = geo.width;
    const foodMax = Math.max(1, geo.foodMax);
    const settleFood = (s: { x: number; y: number; radius: number }) => {
      const r = Math.max(1, Math.ceil(s.radius * 1.4));
      let sum = 0;
      let k = 0;
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const cx = s.x + dx;
          const cy = s.y + dy;
          if (cx < 0 || cy < 0 || cx >= geo.width || cy >= geo.height) continue;
          sum += geo.food[cy * w + cx] ?? 0;
          k++;
        }
      }
      return k ? Math.min(1, sum / k / foodMax) : 0;
    };

    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    const euler = new THREE.Euler();
    const col = new THREE.Color();
    const place = (mesh: THREE.InstancedMesh, px: number, py: number, pz: number, rot: number, sx: number, sy: number, sz: number, hex: number, tint: number): number => {
      euler.set(0, rot, 0);
      quat.setFromEuler(euler);
      scale.set(sx, sy, sz);
      col.setHex(hex).multiplyScalar(tint);
      let first = -1;
      for (const [ox, oz] of tilePlacements(geo, px, pz)) {
        pos.set(ox, py, oz);
        m4.compose(pos, quat, scale);
        if (mesh.count < mesh.instanceMatrix.count) {
          const idx = mesh.count;
          mesh.setMatrixAt(idx, m4);
          mesh.setColorAt(idx, col);
          mesh.count++;
          if (first < 0) first = idx;
        }
      }
      return first;
    };
    const hashOf = (a: number, b: number) => hash01(a * 31 + b * 7, geo.seed + 11);

    // houses ------------------------------------------------------------
    {
      const body = new THREE.BoxGeometry(1, 1, 1);
      const roof = new THREE.ConeGeometry(0.85, 0.62, 4);
      roof.translate(0, 0.81, 0);
      const merged = mergeGeoms(body, roof);
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0.05 });
      const mesh = new THREE.InstancedMesh(merged, mat, total * 4);
      mesh.count = 0;
      const owner = new Int32Array(total * 4);
      mesh.name = "buildings";
      mesh.castShadow = true;
      this.buildings = mesh;
      this.buildingOwner = owner;
      this.scene.add(mesh);
      for (const s of this.settlements) {
        for (let b = 0; b < s.count; b++) {
          const h = hashOf(s.id, b);
          const h2 = hash01(s.id * 31 + b * 7, geo.seed + 23);
          const ang = h2 * Math.PI * 2;
          // cluster homes around a central plaza (market square)
          const rad = (0.22 + 0.78 * Math.sqrt(h)) * s.radius;
          const px = s.center.x + Math.cos(ang) * rad;
          const pz = s.center.z + Math.sin(ang) * rad;
          const py = heightAt(geo, px, pz);
          if (py < geo.waterLevel + 0.25) continue;
          const rot = (h * 7) % (Math.PI * 2);
          const idx = place(mesh, px, py, pz, rot, 0.85 + h * 0.9, 0.8 + h2 * 1.1, 0.85 + h2 * 0.9, PALETTE.building, 0.85 + h2 * 0.3);
          if (idx >= 0) owner[idx] = s.id;
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // central market / government tower ---------------------------------
    {
      const body = new THREE.BoxGeometry(1, 1.7, 1);
      body.translate(0, 0.85, 0);
      const slab = new THREE.BoxGeometry(1.7, 0.16, 1.7);
      slab.translate(0, 1.78, 0);
      const top = new THREE.BoxGeometry(0.85, 0.55, 0.85);
      top.translate(0, 2.14, 0);
      const merged = mergeGeoms(body, slab, top);
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.1 });
      let cap = 0;
      for (const s of this.settlements) cap += (1 + (s.pop > 30 ? 1 : 0) + (s.pop > 90 ? 1 : 0)) * 4;
      const mesh = new THREE.InstancedMesh(merged, mat, cap);
      mesh.count = 0;
      mesh.name = "coreBuildings";
      mesh.castShadow = true;
      this.coreBuildings = mesh;
      this.scene.add(mesh);
      for (const s of this.settlements) {
        const cores = 1 + (s.pop > 30 ? 1 : 0) + (s.pop > 90 ? 1 : 0);
        for (let b = 0; b < cores; b++) {
          const ang = hash01(s.id + b * 13, geo.seed + 29) * Math.PI * 2;
          const rad = 0.14 * s.radius * (0.7 + 0.5 * hash01(s.id * 3 + b, geo.seed + 31));
          const px = s.center.x + Math.cos(ang) * rad;
          const pz = s.center.z + Math.sin(ang) * rad;
          const py = heightAt(geo, px, pz);
          if (py < geo.waterLevel + 0.25) continue;
          const tall = b === 0; // government = tallest at the very centre
          const sc = 0.8 + Math.min(1.2, Math.sqrt(s.pop) * 0.09);
          place(mesh, px, py, pz, hash01(s.id + b, geo.seed + 37) * Math.PI, sc * (tall ? 1.1 : 0.85), sc * (tall ? 1.25 : 0.8), sc * (tall ? 1.1 : 0.85), tall ? PALETTE.buildingStone : PALETTE.buildingRoof, 0.9 + hash01(s.id * 5 + b, geo.seed + 41) * 0.2);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // farm sheds on the settlement fringe -------------------------------
    {
      const body = new THREE.BoxGeometry(0.9, 0.7, 0.7);
      body.translate(0, 0.35, 0);
      const roof = new THREE.ConeGeometry(0.6, 0.55, 4);
      roof.translate(0, 0.78, 0);
      const merged = mergeGeoms(body, roof);
      const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
      let cap = 0;
      for (const s of this.settlements) cap += Math.min(12, Math.max(1, Math.round(s.count / 3))) * 4;
      const mesh = new THREE.InstancedMesh(merged, mat, cap);
      mesh.count = 0;
      mesh.name = "farmSheds";
      mesh.castShadow = true;
      this.farmSheds = mesh;
      this.scene.add(mesh);
      for (const s of this.settlements) {
        const sheds = Math.min(12, Math.max(1, Math.round(s.count / 3)));
        const fr = settleFood(s);
        for (let b = 0; b < sheds; b++) {
          const h = hash01(s.id * 91 + b, geo.seed + 43);
          const ang = h * Math.PI * 2;
          const rad = (0.92 + 0.25 * hash01(s.id * 17 + b, geo.seed + 47)) * s.radius;
          const px = s.center.x + Math.cos(ang) * rad;
          const pz = s.center.z + Math.sin(ang) * rad;
          const py = heightAt(geo, px, pz);
          if (py < geo.waterLevel + 0.2) continue;
          place(mesh, px, py, pz, h * Math.PI * 2, 1, 1, 1, PALETTE.building, 0.7 + fr * 0.45);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // farmland plots ringing each settlement, tied to local food ---------
    {
      const patch = new THREE.BoxGeometry(0.9, 0.09, 0.9);
      const mat = new THREE.MeshStandardMaterial({ color: PALETTE.field, roughness: 1, metalness: 0 });
      let cap = 0;
      for (const s of this.settlements) cap += Math.min(24, Math.max(4, Math.round(s.radius * 1.6))) * 4;
      const mesh = new THREE.InstancedMesh(patch, mat, cap);
      mesh.count = 0;
      mesh.name = "farmFields";
      mesh.receiveShadow = true;
      this.farmFields = mesh;
      this.scene.add(mesh);
      for (const s of this.settlements) {
        const fr = settleFood(s);
        const plots = Math.max(1, Math.round(Math.min(24, Math.max(4, s.radius * 1.6)) * (0.35 + fr * 0.65)));
        for (let b = 0; b < plots; b++) {
          const h = hash01(s.id * 55 + b, geo.seed + 53);
          const ang = h * Math.PI * 2;
          const rad = (1.2 + 0.6 * hash01(s.id * 29 + b, geo.seed + 59)) * s.radius;
          const px = s.center.x + Math.cos(ang) * rad;
          const pz = s.center.z + Math.sin(ang) * rad;
          const py = heightAt(geo, px, pz);
          if (py < geo.waterLevel + 0.1) continue;
          const scl = 0.5 + fr * 0.75;
          place(mesh, px, py, pz, 0, scl, 1, scl, PALETTE.field, 0.55 + fr * 0.5);
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private buildPeople(): void {
    if (this.people) return;
    const body = new THREE.BoxGeometry(0.3, 0.8, 0.2);
    body.translate(0, 0.4, 0);
    const head = new THREE.SphereGeometry(0.15, 8, 6);
    head.translate(0, 0.9, 0);
    const merged = mergeGeoms(body, head);
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0.05 });
    const mesh = new THREE.InstancedMesh(merged, mat, MAX_PEOPLE);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count = 0;
    mesh.setColorAt(0, new THREE.Color(1, 1, 1)); // allocate instanceColor
    mesh.name = "people";
    this.people = mesh;
    this.scene.add(mesh);
    this.applyVisibility();
  }

  private updatePeople(dt: number, now: number): void {
    if (!this.people) this.buildPeople();
    const geo = this.geo;
    const mesh = this.people!;
    void dt;
    if (!geo || !this.curAgents || !this.prevAgents) return;
    const camDist = this.camera.position.distanceTo(this.controls.target);
    const show = camDist < this.worldDiag * 0.62 && this.layerVisibility.agents === true;
    mesh.visible = show;
    if (!show) return;

    const alpha = Math.min(1, (now - this.lastSnapAt) / SNAP_LERP_MS);
    const ease = alpha * alpha * (3 - 2 * alpha);
    const cur = this.curAgents;
    const prev = this.prevAgents;
    const count = this.agentCount;
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    const scale = new THREE.Vector3();
    let n = 0;
    for (let i = 0; i < count; i++) {
      const flags = cur[i * 3 + 2] ?? 0;
      if (!(flags & AGENT_FLAG.alive)) continue;
      const pcx = prev[i * 3] ?? cur[i * 3] ?? 0;
      const pcz = prev[i * 3 + 1] ?? cur[i * 3 + 1] ?? 0;
      const ccx = cur[i * 3] ?? pcx;
      const ccz = cur[i * 3 + 1] ?? pcz;
      const cx = pcx + (ccx - pcx) * ease;
      const cz = pcz + (ccz - pcz) * ease;
      const [wx, wz] = cellToWorld(geo, cx, cz);
      const y = heightAt(geo, wx, wz);
      const dirX = ccx - pcx;
      const dirZ = ccz - pcz;
      euler.set(0, Math.atan2(dirZ, dirX), 0);
      quat.setFromEuler(euler);
      const s = 1 - (flags & AGENT_FLAG.child ? 0.35 : 0);
      scale.set(s, s, s);
      for (const [ox, oz] of tilePlacements(geo, wx, wz)) {
        pos.set(ox, y, oz);
        m4.compose(pos, quat, scale);
        if (n < mesh.count) mesh.setMatrixAt(n++, m4);
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor && this.agentColors) {
      (mesh.instanceColor.array as Float32Array).set(this.agentColors.subarray(0, n * 3));
      mesh.instanceColor.needsUpdate = true;
    }
    this.statsVisible += n;
    this.statsTotal += MAX_PEOPLE;
  }

  private buildLightsMesh(): void {
    this.lights?.removeFromParent();
    (this.lights?.material as THREE.Material | undefined)?.dispose();
    this.lights?.geometry.dispose();
    this.lights = null;
    const box = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const mat = new THREE.MeshStandardMaterial({ color: PALETTE.light, emissive: PALETTE.light, emissiveIntensity: 0 });
    const mesh = new THREE.InstancedMesh(box, mat, 256);
    mesh.count = 0;
    mesh.name = "nightlights";
    this.lights = mesh;
    this.scene.add(mesh);
    this.applyVisibility();
  }

  private updateLightsMesh(): void {
    const geo = this.geo;
    const mesh = this.lights;
    if (!geo || !mesh) return;
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    let n = 0;
    const cap = Math.min(256, this.settlements.length * 4);
    for (const s of this.settlements) {
      const scl = Math.min(2.4, 0.5 + Math.sqrt(s.pop) * 0.06);
      for (const [ox, oz] of tilePlacements(geo, s.center.x, s.center.z)) {
        if (n >= cap) break;
        pos.set(ox, s.center.y + 1.4, oz);
        m4.makeScale(scl, scl, scl).setPosition(pos);
        mesh.setMatrixAt(n++, m4);
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------------------------------------------------------------- weather --

  /**
   * V1.5 living sky: a field of drifting cloud puffs above the world plus a
   * lightweight rain-streak field over cells that report rain/storm. Clouds
   * wrap periodically so the sky tiles like the terrain.
   */
  private buildWeather(): void {
    const geo = this.geo!;
    this.clouds?.removeFromParent();
    (this.clouds?.material as THREE.Material | undefined)?.dispose();
    this.clouds?.geometry.dispose();
    this.rain?.removeFromParent();
    (this.rain?.material as THREE.Material | undefined)?.dispose();
    this.rain?.geometry.dispose();
    this.clouds = null;
    this.rain = null;
    this.weatherActive = false;
    this.weatherFog = 0;

    const puffA = new THREE.SphereGeometry(1, 8, 6);
    const puffB = new THREE.SphereGeometry(0.72, 8, 6);
    puffB.scale(1.15, 0.85, 0.8).translate(0.95, 0.08, 0.12);
    const puffC = new THREE.SphereGeometry(0.62, 8, 6);
    puffC.scale(1.2, 0.8, 0.9).translate(-0.85, 0.1, -0.18);
    const cloudGeo = mergeGeoms(puffA, puffB, puffC);
    const cloudMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0.92,
    });
    const cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, CLOUDS);
    cloudMesh.count = 0;
    cloudMesh.name = "clouds";
    cloudMesh.renderOrder = 6;
    cloudMesh.frustumCulled = false;
    this.clouds = cloudMesh;
    this.scene.add(cloudMesh);

    const hw = geo.width / 2;
    const hh = geo.height / 2;
    const ceilY = geo.heightAmp * 1.6 + 8;
    this.cloudInsts = [];
    for (let i = 0; i < CLOUDS; i++) {
      const hx = hash01(i * 7 + 3, geo.seed + 101);
      const hz = hash01(i * 13 + 1, geo.seed + 103);
      const hs = hash01(i * 19 + 5, geo.seed + 107);
      this.cloudInsts.push({
        x: (hx * 2 - 1) * hw,
        z: (hz * 2 - 1) * hh,
        y: ceilY * (0.72 + hs * 0.5),
        s: 2 + hs * 4.5,
        speed: 0.5 + hs * 1.6,
        phase: hs * Math.PI * 2,
        dark: false,
      });
    }

    const streak = new THREE.BoxGeometry(0.04, 1, 0.04);
    streak.translate(0, 0.5, 0);
    const rainMat = new THREE.MeshBasicMaterial({ color: 0x9fc4e8, transparent: true, opacity: 0.55 });
    const rainMesh = new THREE.InstancedMesh(streak, rainMat, RAIN_STREAKS);
    rainMesh.count = 0;
    rainMesh.name = "rain";
    rainMesh.renderOrder = 7;
    rainMesh.frustumCulled = false;
    this.rain = rainMesh;
    this.scene.add(rainMesh);
    this.applyVisibility();
  }

  private updateWeather(snapshot: Snapshot): void {
    const geo = this.geo;
    if (!geo || !this.clouds) return;
    const wet = (snapshot.weather ?? []).filter((e) => e[2] === 1 || e[2] === 2);
    const storm = wet.some((e) => e[2] === 2);
    this.weatherActive = wet.length > 0;
    this.weatherFog = this.weatherActive ? (storm ? 0.85 : 0.5) : 0;

    const ceilY = geo.heightAmp * 1.6 + 8;

    // storm darkens and packs the cloud field
    const n = Math.min(CLOUDS, Math.round(CLOUDS * (this.weatherActive ? (storm ? 0.92 : 0.8) : 0.6)));
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const c = this.cloudInsts[i]!;
      pos.set(c.x, c.y, c.z);
      m4.makeScale(c.s, c.s * 0.42, c.s).setPosition(pos);
      this.clouds.setMatrixAt(i, m4);
      const dark = storm && (i % 3 === 0);
      c.dark = dark;
      col.setHex(dark ? 0x8a97a6 : 0xffffff).multiplyScalar(dark ? 0.82 : 1);
      this.clouds.setColorAt(i, col);
    }
    this.clouds.count = n;
    this.clouds.instanceMatrix.needsUpdate = true;
    if (this.clouds.instanceColor) this.clouds.instanceColor.needsUpdate = true;

    // rain streaks under each weather cell
    const rainMesh = this.rain;
    if (rainMesh) {
      let ri = 0;
      if (wet.length) {
        this.rainInsts = [];
        for (const e of wet.slice(0, 24)) {
          const [wx, wz] = cellToWorld(geo, e[1]!, e[2]!);
          const cellStreaks = e[2] === 2 ? 40 : 22;
          for (let k = 0; k < cellStreaks; k++) {
            const hk = hash01(e[1]! * 31 + e[2]! * 17 + k * 7, geo.seed + 113);
            this.rainInsts.push({
              x: wx + (hk - 0.5) * 2,
              z: wz + (hash01(e[1]! * 13 + e[2]! * 29 + k * 3, geo.seed + 127) - 0.5) * 2,
              y: 2 + hk * (ceilY - 4),
              h: (0.8 + hk * 0.9) * (e[2] === 2 ? 1.4 : 1),
              phase: hk * Math.PI * 2,
            });
            ri++;
          }
        }
      }
      const rainCount = Math.min(RAIN_STREAKS, this.rainInsts.length);
      for (let i = 0; i < rainCount; i++) {
        const r = this.rainInsts[i]!;
        pos.set(r.x, r.y, r.z);
        m4.makeScale(1, r.h, 1).setPosition(pos);
        rainMesh.setMatrixAt(i, m4);
      }
      rainMesh.count = rainCount;
      rainMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateWeatherMotion(dt: number, now: number): void {
    const clouds = this.clouds;
    if (!clouds || clouds.count === 0) return;
    const geo = this.geo;
    if (!geo) return;
    const w = geo.width;
    const h = geo.height;
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (let i = 0; i < clouds.count; i++) {
      const c = this.cloudInsts[i]!;
      c.x = wrapContinuous(c.x + c.speed * dt, w);
      c.z = wrapContinuous(c.z + Math.sin(now * 0.0001 + c.phase) * 0.08 * dt, h);
      c.y += Math.sin(now * 0.0004 + c.phase) * 0.06 * dt;
      pos.set(c.x, c.y, c.z);
      m4.makeScale(c.s, c.s * 0.42, c.s).setPosition(pos);
      clouds.setMatrixAt(i, m4);
    }
    clouds.instanceMatrix.needsUpdate = true;

    const rainMesh = this.rain;
    if (rainMesh && rainMesh.count > 0 && this.weatherActive) {
      const ceilY = geo.heightAmp * 1.6 + 8;
      for (let i = 0; i < rainMesh.count; i++) {
        const r = this.rainInsts[i]!;
        r.y -= 26 * dt;
        if (r.y < 0.6) r.y = ceilY;
        pos.set(r.x, r.y, r.z);
        m4.makeScale(1, r.h, 1).setPosition(pos);
        rainMesh.setMatrixAt(i, m4);
      }
      rainMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private setupOverlays(): void {
    for (const ov of this.overlays.values()) {
      ov.mesh.removeFromParent();
      ov.mesh.geometry.dispose();
      (ov.mesh.material as THREE.Material).dispose();
    }
    this.overlays.clear();
    if (!this.geo) return;
    const ring = new THREE.RingGeometry(0.95, 1.25, 24);
    for (const key of Object.keys(OVERLAY_COLORS)) {
      const mat = new THREE.MeshBasicMaterial({
        color: OVERLAY_COLORS[key]!,
        transparent: true,
        opacity: 0.6,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.InstancedMesh(ring, mat, 512);
      mesh.count = 0;
      mesh.name = key;
      mesh.visible = this.layerVisibility[key] === true;
      this.scene.add(mesh);
      this.overlays.set(key, { mesh });
    }
  }

  private updateOverlays(snapshot: Snapshot): void {
    const geo = this.geo;
    if (!geo) return;
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const euler = new THREE.Euler();
    euler.set(-Math.PI / 2, 0, 0);
    quat.setFromEuler(euler);
    const scale = new THREE.Vector3();
    const col = new THREE.Color();

    const place = (type: string, list: number[][], scaleBase: number, colorFn?: (e: number[]) => number) => {
      const ov = this.overlays.get(type);
      if (!ov) return;
      const mesh = ov.mesh;
      const sizeOf = (e: number[]) =>
        type === "weather" || type === "disasters" ? 2.2 : type === "drought" ? 3 : 1 + Math.sqrt(Math.max(1, e[3] ?? 1)) * 0.35;
      let n = 0;
      const cap = mesh.count;
      for (const e of list) {
        if (n >= cap) break;
        const [wx, wz] = cellToWorld(geo, e[1]!, e[2]!);
        const h = heightAt(geo, wx, wz);
        const s = scaleBase * sizeOf(e);
        scale.set(s, s, s);
        col.setHex(colorFn ? colorFn(e) : (OVERLAY_COLORS[type] ?? 0xffffff));
        for (const [ox, oz] of tilePlacements(geo, wx, wz)) {
          if (n >= cap) break;
          pos.set(ox, h + 0.14, oz);
          m4.compose(pos, quat, scale);
          mesh.setMatrixAt(n, m4);
          mesh.setColorAt(n, col);
          n++;
        }
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    };

    place("groups", snapshot.groups, 1, (e) => intColor(e[3]!, 0x22d3ee));
    place("conflicts", snapshot.conflicts, 1.2);
    place("polities", snapshot.polities, 1, (e) => intColor(e[3]!, OVERLAY_COLORS.polities!));
    place("civilizations", snapshot.civilizations, 1.3, (e) => intColor(e[3]!, OVERLAY_COLORS.civilizations!));
    place("wars", snapshot.wars, 1.5);
    place("cultures", snapshot.cultures, 1.1, (e) => intColor(e[3]!, OVERLAY_COLORS.cultures!));
    place("weather", snapshot.weather, 1, (e) => weatherColor(e[2]!));
    place("disasters", snapshot.disasters, 1.1, (e) => intColor(e[3]!, OVERLAY_COLORS.disasters!));
    place("drought", snapshot.drought, 1, () => OVERLAY_COLORS.drought!);
  }

  // ---------------------------------------------------------------- fx -------

  private spawnEventFx(ev: EventRecord): void {
    const geo = this.geo;
    if (!geo) return;
    const colorHex = EVENT_RING_COLORS[ev.type] ?? 0xffffff;
    let pos: THREE.Vector3 | null = null;
    if (ev.agentId !== undefined && this.curAgents && ev.agentId! * 3 + 1 < this.curAgents.length) {
      const i = ev.agentId! * 3;
      const [wx, wz] = cellToWorld(geo, this.curAgents[i] ?? 0, this.curAgents[i + 1] ?? 0);
      pos = new THREE.Vector3(wx, 0, wz);
    }
    if (!pos) return;
    pos.y = heightAt(geo, pos.x, pos.z) + 0.25;

    if (ev.type === "trade_completed") {
      this.spawnFxLine(pos);
    } else {
      this.spawnFxRing(pos, colorHex, ev.type);
    }
  }

  private spawnFxRing(pos: THREE.Vector3, colorHex: number, type: string): void {
    let ring = this.fxRings.find((r) => !r.active);
    if (!ring) {
      if (this.fxRings.length >= MAX_FX_RINGS) return;
      const geom = new THREE.RingGeometry(0.55, 0.7, 28);
      const mat = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 9;
      this.scene.add(mesh);
      ring = { mesh, active: false, born: 0, life: 1.4, from: 0.5, to: 0, color: new THREE.Color() };
      this.fxRings.push(ring);
    }
    ring.active = true;
    ring.born = performance.now();
    ring.color.setHex(colorHex);
    ring.life = type === "disaster" || type === "war" || type === "conflict" ? 2.0 : 1.4;
    ring.from = type === "birth" || type === "death" ? 0.4 : 0.8;
    ring.to = 2.2;
    ring.mesh.position.copy(pos);
    ring.mesh.visible = true;
  }

  private spawnFxLine(pos: THREE.Vector3): void {
    let line = this.fxLines.find((l) => !l.active);
    if (!line) {
      if (this.fxLines.length >= MAX_LINES) return;
      const geom = new THREE.CylinderGeometry(0.07, 0.07, 1, 6);
      geom.translate(0, 0.5, 0);
      const mat = new THREE.MeshBasicMaterial({
        color: 0x7dd3fc,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(geom, mat);
      mesh.renderOrder = 9;
      this.scene.add(mesh);
      line = { mesh, active: false, born: 0, life: 1.6 };
      this.fxLines.push(line);
    }
    line.active = true;
    line.born = performance.now();
    line.mesh.position.copy(pos);
    line.mesh.visible = true;
  }

  private updateFx(now: number): void {
    if (this.reducedMotion) return;
    for (const r of this.fxRings) {
      if (!r.active) continue;
      const t = (now - r.born) / (r.life * 1000);
      if (t >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const e = easeOutCubic(t);
      r.mesh.scale.setScalar(r.from + (r.to - r.from) * e);
      const mat = r.mesh.material as THREE.MeshBasicMaterial;
      mat.color.copy(r.color);
      mat.opacity = 0.9 * (1 - t);
    }
    for (const l of this.fxLines) {
      if (!l.active) continue;
      const t = (now - l.born) / (l.life * 1000);
      if (t >= 1) {
        l.active = false;
        l.mesh.visible = false;
        continue;
      }
      (l.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - t);
    }
  }

  // ---------------------------------------------------------------- pick -----

  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerMoved = false;

  private onPointerDown = (e: PointerEvent): void => {
    if (this.disposed || e.button !== 0) return;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerMoved = false;
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (this.disposed || e.button !== 0) return;
    if (this.pointerMoved) return;
    const rect = this.gl.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, this.camera);

    const targets: THREE.Object3D[] = [];
    if (this.people && this.people.visible) targets.push(this.people);
    if (this.buildings && this.buildings.visible) targets.push(this.buildings);
    if (this.terrain) targets.push(this.terrain);

    const hits = raycaster.intersectObjects(targets, false);
    if (!hits.length) return;
    const h = hits[0]!;

    if (h.object === this.people && h.instanceId !== undefined && this.curAgents) {
      const id = h.instanceId;
      const flags = this.curAgents[id * 3 + 2] ?? 0;
      if (!(flags & AGENT_FLAG.alive)) return;
      this.opts.callbacks.onPick("agent", id, this.curAgents[id * 3] ?? 0, this.curAgents[id * 3 + 1] ?? 0);
      return;
    }
    if (h.object === this.buildings && h.instanceId !== undefined) {
      const owner = this.buildingOwner?.[h.instanceId];
      if (owner === undefined) return;
      const s = this.settlements.find((x) => x.id === owner);
      if (!s) return;
      this.opts.callbacks.onPick("settlement", s.id, s.x, s.y);
      return;
    }
    if (h.object === this.terrain) {
      const p = h.point;
      let best: Settling | null = null;
      let bestD = Infinity;
      for (const s of this.settlements) {
        const d = Math.hypot(p.x - s.center.x, p.z - s.center.z);
        if (d < Math.max(2.6, s.radius * 0.9) && d < bestD) {
          best = s;
          bestD = d;
        }
      }
      if (best) this.opts.callbacks.onPick("settlement", best.id, best.x, best.y);
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY) > 4) {
      this.pointerMoved = true;
    }
  };

  // ---------------------------------------------------------------- camera ---

  private zoomValue(): number {
    const d = this.camera.position.distanceTo(this.controls.target);
    return this.worldDiag / Math.max(1e-3, d);
  }

  private doRecenter(): void {
    if (!this.geo) return;
    const fit = this.fitDistance();
    const start = this.camera.position.distanceTo(this.controls.target);
    this.tween = {
      active: true,
      t0: performance.now(),
      dur: 900,
      fromDist: start,
      toDist: fit,
      fromTarget: this.controls.target.clone(),
      toTarget: new THREE.Vector3(0, 0, 0),
      fromPolar: this.sphericalPolar(),
      toPolar: 1.05,
    };
  }

  private sphericalPolar(): number {
    const offset = this.camera.position.clone().sub(this.controls.target);
    return Math.acos(THREE.MathUtils.clamp(offset.y / Math.max(1e-6, offset.length()), -1, 1));
  }

  private fitDistance(): number {
    const aspect = Math.max(0.4, this.camera.aspect || 1);
    const fov = (this.camera.fov * Math.PI) / 180;
    const h = this.worldDiag * 0.62;
    return Math.max(6, h / (2 * Math.tan(fov / 2) * Math.min(1, aspect)));
  }

  private updateCameraTween(now: number): void {
    if (this.recenter && this.geo) {
      this.recenter = false;
      this.doRecenter();
    }
    if (!this.tween || !this.tween.active) return;
    const tw = this.tween;
    const t = Math.min(1, (now - tw.t0) / tw.dur);
    const e = t * t * (3 - 2 * t);
    tw.fromTarget.lerp(tw.toTarget, e);
    this.controls.target.copy(tw.fromTarget);
    const dist = tw.fromDist + (tw.toDist - tw.fromDist) * e;
    const polar = tw.fromPolar + (tw.toPolar - tw.fromPolar) * e;
    const offset = new THREE.Vector3(
      Math.sin(polar) * Math.sin(this.sunAz),
      Math.cos(polar),
      Math.sin(polar) * Math.cos(this.sunAz),
    );
    this.camera.position.copy(this.controls.target).addScaledVector(offset, dist);
    if (t >= 1) this.tween.active = false;
  }

  private updateFollow(): void {
    const id = this.followAgentId;
    if (id === null || !this.geo || !this.curAgents) return;
    const i = id * 3;
    if (i + 1 >= this.curAgents.length) return;
    const [wx, wz] = cellToWorld(this.geo, this.curAgents[i] ?? 0, this.curAgents[i + 1] ?? 0);
    const target = new THREE.Vector3(wx, heightAt(this.geo, wx, wz) + 0.6, wz);
    this.controls.target.lerp(target, 0.06);
    const dist = this.camera.position.distanceTo(this.controls.target);
    const lo = this.worldDiag * 0.12;
    const hi = this.worldDiag * 0.4;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (dist > hi) this.camera.position.copy(this.controls.target).addScaledVector(dir, hi);
    else if (dist < lo) this.camera.position.copy(this.controls.target).addScaledVector(dir, lo);
  }

  private wrapCameraTarget(): void {
    const geo = this.geo;
    if (!geo) return;
    const t = this.controls.target;
    const oldX = t.x;
    const oldZ = t.z;
    const newX = wrapContinuous(oldX, geo.width);
    const newZ = wrapContinuous(oldZ, geo.height);
    if (newX !== oldX || newZ !== oldZ) {
      t.x = newX;
      t.z = newZ;
      this.camera.position.x += newX - oldX;
      this.camera.position.z += newZ - oldZ;
    }
  }

  // ---------------------------------------------------------------- time -----

  private applyTimeOfDay(): void {
    const hour = this.timeOfDay;
    const day = Math.sin(((hour - 6) / 24) * Math.PI * 2);
    // Night is a clearly visible blue twilight (never near-black) so the world
    // stays legible, while the sim clock still drives a clear day/night cycle.
    const dark = THREE.MathUtils.clamp(0.75 - Math.max(0, day) * 0.75, 0, 1);
    const warm = 1 - THREE.MathUtils.clamp(Math.abs(hour - 18.5) / 4, 0, 1);

    this.sun.intensity = 0.5 + Math.max(0, day) * 1.9;
    this.sun.color.setHex(0xffffff).lerp(new THREE.Color(0xffc07a), warm * 0.5);
    const sunDir = new THREE.Vector3(
      Math.sin(this.sunAz) * Math.max(0.1, day),
      Math.max(0.08, day),
      Math.cos(this.sunAz),
    ).normalize();
    this.sun.position.copy(this.controls.target).addScaledVector(sunDir, this.worldDiag);
    this.sun.target.position.copy(this.controls.target);

    this.hemi.intensity = 0.5 + Math.max(0, day) * 1.0;
    const sky = new THREE.Color(0xbfd9ff).lerp(new THREE.Color(0x25364f), dark);
    const ground = new THREE.Color(0x6b7a5e).lerp(new THREE.Color(0x3a4a3a), dark);
    this.hemi.color.copy(sky);
    this.hemi.groundColor.copy(ground);

    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(new THREE.Color(0xbdd4e6).lerp(new THREE.Color(0x1c2c42), dark));
    const wf = this.weatherFog;
    fog.near = wf > 0 ? this.worldDiag * (0.1 - wf * 0.045) : this.worldDiag * 0.1;
    fog.far = wf > 0 ? this.worldDiag * (0.9 - wf * 0.55) : this.worldDiag * 0.9;
    this.gl.setClearColor(new THREE.Color(0x7fb3d5).lerp(new THREE.Color(0x243a50), dark));

    if (this.lights) {
      (this.lights.material as THREE.MeshStandardMaterial).emissiveIntensity = Math.max(0, dark * 3.2);
    }
  }

  // ---------------------------------------------------------------- layers ---

  private applyVisibility(): void {
    const v = this.layerVisibility;
    if (this.treeMeshes.length) {
      for (const m of this.treeMeshes) m.visible = v.food === true;
    } else if (this.trees) this.trees.visible = v.food === true;
    if (this.foodFields) this.foodFields.visible = v.food === true;
    if (this.rocks) this.rocks.visible = v.resources === true;
    if (this.buildings) this.buildings.visible = v.settlements === true;
    if (this.coreBuildings) this.coreBuildings.visible = v.settlements === true;
    if (this.farmSheds) this.farmSheds.visible = v.settlements === true;
    if (this.farmFields) this.farmFields.visible = v.settlements === true;
    if (this.lights) this.lights.visible = v.settlements === true;
    if (this.clouds) this.clouds.visible = v.weather === true;
    if (this.rain) this.rain.visible = v.weather === true;
    if (this.people) this.people.visible = v.agents === true;
    if (this.roads) this.roads.visible = v.infrastructure === true;
    for (const ov of this.overlays.values()) {
      ov.mesh.visible = v[ov.mesh.name] === true;
    }
  }

  private updateSelectionRing(): void {
    const geo = this.geo;
    if (!geo) return;
    if (!this.selection) {
      if (this.selectionRing) this.selectionRing.visible = false;
      return;
    }
    const s = this.selection;
    const [wx, wz] = cellToWorld(geo, s.x, s.y);
    if (!this.selectionRing) {
      const geom = new THREE.RingGeometry(1.2, 1.5, 36);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd27a,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.selectionRing = new THREE.Mesh(geom, mat);
      this.selectionRing.rotation.x = -Math.PI / 2;
      this.selectionRing.renderOrder = 8;
      this.scene.add(this.selectionRing);
    }
    const py = heightAt(geo, wx, wz) + 0.2;
    this.selectionRing.position.set(wx, py, wz);
    this.selectionRing.visible = true;
  }

  // ---------------------------------------------------------------- loop -----

  private frame = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    const now = performance.now();
    const dt = Math.min(0.05, (now - this.lastT) / 1000);
    this.lastT = now;
    if (dt > 0) this.fps += (1 / dt - this.fps) * 0.05;

    this.statsVisible = 0;
    this.statsTotal = 0;

    this.updateCameraTween(now);
    this.updateFollow();
    this.controls.update();
    this.wrapCameraTarget();
    this.applyTimeOfDay();

    if (this.geo) {
      if (!this.reducedMotion) this.animateWater(now / 1000);
      this.updatePeople(dt, now);
      this.updateLightsMesh();
      this.updateFx(now);
      this.updateWeatherMotion(dt, now);
      if (this.selectionRing && this.selectionRing.visible) {
        this.selectionRing.scale.setScalar(0.6 + 0.4 * Math.sin(now * 0.004));
      }
    }

    if (this.treeMeshes.length) {
      const d = this.camera.position.distanceTo(this.controls.target);
      const show = this.layerVisibility.food === true && d < this.worldDiag * 0.72;
      for (const m of this.treeMeshes) m.visible = show;
    }
    if (this.foodFields) {
      const d = this.camera.position.distanceTo(this.controls.target);
      this.foodFields.visible = this.layerVisibility.food === true && d < this.worldDiag * 0.72;
    }

    this.gl.render(this.scene, this.camera);
  };

  private onResize = (): void => {
    const w = this.opts.container.clientWidth || 1;
    const h = this.opts.container.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.gl.setSize(w, h, false);
  };
}

// ------------------------------------------------------------------ helpers

function worldToCell(geo: GeoModel, wx: number, wz: number): [number, number] {
  return [wx + (geo.width - 1) / 2, wz + (geo.height - 1) / 2];
}

/**
 * Toroidal placements of a world-space point: the canonical position plus
 * wrapped copies for points within the wrap margin of a tile edge. Rendering
 * every instance at all its placements makes the world seamless when the
 * camera pans across a border (V1.5 "no visible edge").
 */
function tilePlacements(geo: GeoModel, wx: number, wz: number): [number, number][] {
  const w = geo.width;
  const h = geo.height;
  const hw = w / 2;
  const hh = h / 2;
  const M = wrapMargin(geo);
  const out: [number, number][] = [[wx, wz]];
  if (wx < -hw + M) out.push([wx + w, wz]);
  if (wx > hw - M) out.push([wx - w, wz]);
  if (wz < -hh + M) out.push([wx, wz + h]);
  if (wz > hh - M) out.push([wx, wz - h]);
  return out;
}

function avg(arr: number[]): number {
  if (!arr.length) return 0;
  let s = 0;
  for (const v of arr) s += v;
  return s / arr.length;
}

function avgColorAround(geo: GeoModel, r: number, c: number): RGB {
  const w = geo.width;
  const h = geo.height;
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  for (let dy = -1; dy <= 0; dy++) {
    for (let dx = -1; dx <= 0; dx++) {
      const col = biomeColorAt(geo, wrapCellIndex(c + dx, r + dy, w, h));
      rs.push(col[0]);
      gs.push(col[1]);
      bs.push(col[2]);
    }
  }
  return [avg(rs), avg(gs), avg(bs)];
}

/** Average land elevation around a cell corner (wraps at the tile edges). */
function avgHeightAround(geo: GeoModel, r: number, c: number): number {
  const w = geo.width;
  const h = geo.height;
  let s = 0;
  for (let dy = -1; dy <= 0; dy++) {
    for (let dx = -1; dx <= 0; dx++) {
      s += cellHeight(geo, wrapCellIndex(c + dx, r + dy, w, h));
    }
  }
  return s / 4;
}

function biomeColorAt(geo: GeoModel, i: number): RGB {
  if (geo.water[i]) return WATER_BED;
  return biomeColor(geo, i, geo.food[i] ?? 0);
}

function waterDepthAt(geo: GeoModel, x: number, z: number): number {
  const gx = wrapContinuous(x + (geo.width - 1) / 2, geo.width);
  const gz = wrapContinuous(z + (geo.height - 1) / 2, geo.height);
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const tx = gx - x0;
  const tz = gz - z0;
  const w = geo.width;
  const h = geo.height;
  const d = (cx: number, cz: number) => geo.waterDepth[wrapCellIndex(cx, cz, w, h)] ?? 0;
  const d00 = d(x0, z0);
  const d10 = d(x0 + 1, z0);
  const d01 = d(x0, z0 + 1);
  const d11 = d(x0 + 1, z0 + 1);
  return d00 * (1 - tx) * (1 - tz) + d10 * tx * (1 - tz) + d01 * (1 - tx) * tz + d11 * tx * tz;
}

interface RibbonData {
  positions: number[];
  indices: number[];
}

function ribbonsFromSegments(geo: GeoModel, segments: { x: number; y: number; ox: number; oy: number }[], width: number): RibbonData | null {
  if (!segments.length) return null;
  const positions: number[] = [];
  const indices: number[] = [];
  let vi = 0;
  const hw = width / 2;
  for (const s of segments) {
    const [sx, sz] = cellToWorld(geo, s.x, s.y);
    const [ex, ez] = cellToWorld(geo, s.ox, s.oy);
    const dx = ex - sx;
    const dz = ez - sz;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;
    const h0 = Math.max(geo.waterLevel + 0.06, heightAt(geo, sx, sz));
    const h1 = Math.max(geo.waterLevel + 0.06, heightAt(geo, ex, ez));
    for (const [ox, oz] of tilePlacements(geo, (sx + ex) / 2, (sz + ez) / 2)) {
      const sx2 = sx + ox - (sx + ex) / 2;
      const sz2 = sz + oz - (sz + ez) / 2;
      const ex2 = ex + ox - (sx + ex) / 2;
      const ez2 = ez + oz - (sz + ez) / 2;
      positions.push(
        sx2 - nx * hw, h0, sz2 - nz * hw,
        sx2 + nx * hw, h0, sz2 + nz * hw,
        ex2 - nx * hw, h1, ez2 - nz * hw,
        ex2 + nx * hw, h1, ez2 + nz * hw,
      );
      indices.push(vi, vi + 1, vi + 2, vi + 1, vi + 3, vi + 2);
      vi += 4;
    }
  }
  return { positions, indices };
}

function makeRibbonMesh(data: RibbonData, color: number, opacity: number, castShadow: boolean): THREE.Mesh {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(data.positions, 3));
  geom.setIndex(data.indices);
  geom.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    roughness: 0.55,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = castShadow;
  return mesh;
}

function hash01(x: number, y: number): number {
  let h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (y + 0xc2b2ae35), 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x165667b1);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967295;
}

function intColor(seed: number, fallback: number): number {
  const h = hash01(seed, seed >> 3);
  const r = Math.round((h * 255 + (fallback & 0xff)) / 2);
  const g = Math.round((h * 128 + ((fallback >> 8) & 0xff)) / 2);
  const b = Math.round((h * 64 + ((fallback >> 16) & 0xff)) / 2);
  return (r << 16) | (g << 8) | b;
}

function weatherColor(code: number): number {
  switch (code) {
    case 1: return 0x60a5fa; // rain
    case 2: return 0x93c5fd; // storm
    case 3: return 0xfbbf24; // heat
    case 4: return 0xe2e8f0; // snow
    case 5: return 0xf97316; // fire
    default: return 0x94a3b8;
  }
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}
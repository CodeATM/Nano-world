"use strict";

/* global localStorage, performance, requestAnimationFrame */

// ===========================================================================
// Artificial World — viewer + experiment lab client.
//
// The client NEVER decides outcomes. It sends observer commands to the
// server (play/pause/step/restart/speed/config) and renders whatever the
// simulation reports back. The engine is the only source of truth.
// ===========================================================================

const POLL_MS = 66; // snapshot polling interval

const $ = (sel) => document.querySelector(sel);

const state = {
  expId: null,
  exp: null, // latest experiment info
  schema: null,
  world: null, // {width,height,water,food,resources} + offscreen canvases
  foodCanvas: null,
  terrainCanvas: null,
  resourcesCanvas: null,
  resources: new Map(), // id -> {x,y,type,quantity}
  settlements: [], // [{id,x,y,population}]
  selectedMigration: null, // migration target of the selected agent
  prev: null, // previous snapshot (interpolation)
  cur: null, // current snapshot
  groups: [],
  conflicts: [],
  weatherOverlay: [],
  disastersOverlay: [],
  drought: [],
  polities: [],
  civilizations: [],
  wars: [],
  infrastructure: [],
  cultures: [],
  lastPollAt: 0,
  lastEventId: -1,
  lastFoodSeq: 0,
  lastResourceSeq: -1,
  events: [], // [{type, day, message}]
  effects: [], // floating labels
  camera: { x: 0, y: 0, zoom: 1, fitted: false },
  followId: null,
  selectedId: null,
  runUntilKind: "none",
  pollTimer: null,
  renderTimer: null,
  pointer: { down: false, x: 0, y: 0, moved: 0 },
  debugOn: false,
  overlays: { food: true, resources: true, groups: false, conflicts: false, weather: false, disasters: true, drought: false, polities: false, civilizations: false, wars: false, infrastructure: false, cultures: false },
};

// ---- tiny helpers ----------------------------------------------------------

async function api(path, options) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function fmt(n) {
  if (typeof n !== "number") return String(n);
  if (Number.isInteger(n)) return n.toLocaleString();
  return n.toFixed(2);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}

const HISTORY_KEY = "world.experimentHistory";
function readHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
  } catch {
    return [];
  }
}
function saveHistory(entry) {
  const all = readHistory();
  all.unshift(entry);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(all.slice(0, 30)));
}
function deleteHistory(id) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(readHistory().filter((h) => h.id !== id)));
}

// ===========================================================================
// SCREEN NAVIGATION
// ===========================================================================

function showLab() {
  stopViewer();
  $("#screen-world").classList.add("hidden");
  $("#screen-lab").classList.remove("hidden");
  refreshExperiments();
  renderHistory();
}

function showWorld() {
  $("#screen-lab").classList.add("hidden");
  $("#screen-world").classList.remove("hidden");
  startViewer();
}

// ===========================================================================
// LAB: experiments list + history
// ===========================================================================

function statusLabel(s) {
  return { running: "running", paused: "paused", completed: "done", stopped: "stopped", failed: "failed" }[s] || s;
}

function expRow(exp) {
  const el = document.createElement("div");
  el.className = "exp-item";
  el.innerHTML = `
    <div class="exp-meta">
      <span class="exp-name"></span>
      <span class="exp-sub">${statusLabel(exp.status)} · ${exp.initialPopulation} people · day ${exp.day}, year ${exp.year}</span>
    </div>
    <div class="exp-actions">
      <button class="btn" data-open>Open</button>
      <button class="btn danger" data-delete>✕</button>
    </div>`;
  el.querySelector(".exp-name").textContent = exp.name;
  el.querySelector("[data-open]").addEventListener("click", () => openExperiment(exp.id));
  el.querySelector("[data-delete]").addEventListener("click", async () => {
    await api(`/api/experiments/${exp.id}`, { method: "DELETE" });
    refreshExperiments();
  });
  return el;
}

async function refreshExperiments() {
  const list = $("#experiment-list");
  list.innerHTML = "";
  try {
    const { experiments } = await api("/api/experiments");
    if (experiments.length === 0) {
      list.innerHTML = '<div class="exp-sub" style="color:var(--muted)">No experiments yet — create one on the right.</div>';
    }
    for (const exp of experiments) list.appendChild(expRow(exp));
  } catch (err) {
    list.innerHTML = `<div style="color:var(--danger)">${err.message}</div>`;
  }
}

function historyRow(h) {
  const el = document.createElement("div");
  el.className = "exp-item";
  el.innerHTML = `
    <div class="exp-meta">
      <span class="exp-name"></span>
      <span class="exp-sub">${new Date(h.date).toLocaleString()} · ${fmt(h.result.finalLiving)} alive · ${fmt(h.result.births)} births</span>
    </div>
    <div class="exp-actions">
      <button class="btn" data-view>Results</button>
      <button class="btn danger" data-delete>✕</button>
    </div>`;
  el.querySelector(".exp-name").textContent = h.name;
  el.querySelector("[data-view]").addEventListener("click", () => showResultsModal(h.name, h.result, h.timeline));
  el.querySelector("[data-delete]").addEventListener("click", () => {
    deleteHistory(h.id);
    renderHistory();
  });
  return el;
}

function renderHistory() {
  const list = $("#history-list");
  list.innerHTML = "";
  const all = readHistory();
  if (all.length === 0) {
    list.innerHTML = '<div class="exp-sub" style="color:var(--muted)">Finished experiments are saved here.</div>';
    return;
  }
  for (const h of all) list.appendChild(historyRow(h));
}

// ===========================================================================
// LAB: create form (schema-driven)
// ===========================================================================

const PRESETS = {
  classic: {},
  tiny: { width: 30, height: 30, population: 40, initialFood: 150 },
  booming: { population: 150, initialFood: 800, foodRegrowthPerDay: 15, reproductionProbabilityPerDay: 1.2 },
  harsh: { initialFood: 150, foodRegrowthPerDay: 2, reproductionProbabilityPerDay: 0.2, hungerRatePerDay: 18 },
  dense: { width: 40, height: 40, population: 200, initialFood: 400 },
  civilized: {
    population: 150,
    initialFood: 900,
    foodRegrowthPerDay: 12,
    reproductionProbabilityPerDay: 0.9,
    migrationRegionSize: 16,
    civilizationEnabled: 1,
    cityEnabled: 1,
    infrastructureEnabled: 1,
    infrastructureBuildChancePerDay: 0.02,
    warEnabled: 1,
    cultureEnabled: 1,
    cultureTransmissionChancePerDay: 0.15,
    beliefEnabled: 1,
    beliefFormationChancePerDay: 0.02,
    educationEnabled: 1,
    lawEnabled: 1,
    schoolBuildChancePerDay: 0.02,
    inheritanceEnabled: 1,
    taxationEnabled: 1,
    publicSpendingEnabled: 1,
  },
  mercantile: {
    population: 150,
    initialFood: 900,
    foodRegrowthPerDay: 12,
    migrationRegionSize: 16,
    marketEnabled: 1,
    moneyEnabled: 1,
    currencyEmergenceTrades: 150,
    bankingEnabled: 1,
    inheritanceEnabled: 1,
    taxationEnabled: 1,
    educationEnabled: 1,
  },
  scientific: {
    population: 160,
    initialFood: 1000,
    foodRegrowthPerDay: 12,
    migrationRegionSize: 16,
    scienceEnabled: 1,
    scienceDiscoveryChancePerDay: 0.01,
    educationEnabled: 1,
    lawEnabled: 1,
    schoolBuildChancePerDay: 0.02,
    infrastructureEnabled: 1,
    infrastructureBuildChancePerDay: 0.02,
    civilizationEnabled: 1,
    cityEnabled: 1,
    cultureEnabled: 1,
  },
};

async function loadSchema() {
  const { schema } = await api("/api/config-schema");
  state.schema = schema;
  buildSchemaForm();
}

function buildSchemaForm() {
  const container = $("#schema-form");
  container.innerHTML = "";
  const byGroup = new Map();
  for (const field of state.schema.fields) {
    if (field.key === "seed") continue; // dedicated seed input below
    if (!byGroup.has(field.group)) byGroup.set(field.group, []);
    byGroup.get(field.group).push(field);
  }
  for (const group of state.schema.groups) {
    const fields = byGroup.get(group.key);
    if (!fields || fields.length === 0) continue;
    const div = document.createElement("div");
    div.className = "schema-group";
    div.innerHTML = `<div class="group-label">${group.label}</div>`;
    for (const f of fields) {
      const badge = f.runtime
        ? '<span class="f-badge">live</span>'
        : '<span class="f-badge immutable">restart</span>';
      const row = document.createElement("label");
      row.className = "schema-field";
      if (f.type === "select") {
        const options = (f.options || [])
          .map((o) => `<option value="${o}" ${o === f.default ? "selected" : ""}>${o}</option>`)
          .join("");
        row.innerHTML = `
          <span class="f-label" title="${f.description}">${f.label} ${badge}</span>
          <select data-key="${f.key}">${options}</select>`;
      } else {
        row.innerHTML = `
          <span class="f-label" title="${f.description}">${f.label} ${badge}
            <span class="f-tag">${f.type === "percent" ? "%" : ""}</span>
          </span>
          <input type="number" step="${f.step}" min="${f.min}" max="${f.max}"
                 value="${f.default}" data-key="${f.key}" />`;
      }
      div.appendChild(row);
    }
    container.appendChild(div);
  }
  applyPreset("classic");
}

function applyPreset(name) {
  const overrides = PRESETS[name] || {};
  for (const field of state.schema.fields) {
    const input = document.querySelector(`[data-key="${field.key}"]`);
    if (!input) continue;
    input.value = overrides[field.key] != null ? overrides[field.key] : field.default;
  }
}

function collectConfig() {
  const config = {};
  for (const field of state.schema.fields) {
    const input = document.querySelector(`[data-key="${field.key}"]`);
    if (!input) continue;
    if (field.type === "select") {
      config[field.key] = input.value;
      continue;
    }
    const value = Number(input.value);
    config[field.key] = Number.isFinite(value) ? value : field.default;
  }
  const seed = Number($("#create-seed").value);
  config.seed = Number.isFinite(seed) ? seed : Math.floor(Math.random() * 0x100000000);
  return config;
}

function runUntilSpec() {
  switch (state.runUntilKind) {
    case "allDead":
      return { operator: "and", conditions: [{ metric: "population", op: "<=", value: 0 }] };
    case "below10":
      return { operator: "and", conditions: [{ metric: "population", op: "<", value: 10 }] };
    case "year100":
      return { operator: "and", conditions: [{ metric: "year", op: ">=", value: 100 }] };
    default:
      return null;
  }
}

const UNTIL_TEXT = {
  none: "Never stops automatically.",
  allDead: "Stops when every person has died.",
  below10: "Stops when the living population drops below 10.",
  year100: "Stops when the world reaches year 100.",
};

function setupLab() {
  $("#refresh-experiments").addEventListener("click", refreshExperiments);
  $("#create-preset").addEventListener("change", (e) => applyPreset(e.target.value));
  $("#randomize-seed").addEventListener("click", () => {
    $("#create-seed").value = Math.floor(Math.random() * 0x100000000);
  });
  document.querySelectorAll("[data-until]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.runUntilKind = btn.dataset.until;
      document.querySelectorAll("[data-until]").forEach((b) => b.classList.toggle("selected", b === btn));
      $("#run-until-detail").textContent = UNTIL_TEXT[state.runUntilKind];
    });
  });
  document.querySelectorAll("[data-until]").forEach((b) => b.classList.toggle("selected", b.dataset.until === "none"));

  $("#create-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const errors = $("#create-errors");
    errors.innerHTML = "";
    try {
      const config = collectConfig();
      const { experiment } = await api("/api/experiments", {
        method: "POST",
        body: JSON.stringify({ name: $("#create-name").value || "Experiment", config }),
      });
      const spec = runUntilSpec();
      if (spec) {
        await api(`/api/experiments/${experiment.id}/run-until`, {
          method: "POST",
          body: JSON.stringify({ spec }),
        });
      }
      openExperiment(experiment.id);
    } catch (err) {
      errors.innerHTML = err.message;
    }
  });
}

// ===========================================================================
// WORLD: open + polling
// ===========================================================================

async function openExperiment(id) {
  state.expId = id;
  state.selectedId = null;
  state.followId = null;
  state.prev = null;
  state.cur = null;
  state.lastEventId = -1;
  state.lastFoodSeq = 0;
  state.events = [];
  state.effects = [];
  state.camera.fitted = false;
  renderEventFeed();
  renderStats(null);

  try {
    const [info, world] = await Promise.all([
      api(`/api/experiments/${id}`),
      api(`/api/experiments/${id}/world`),
      state.schema ? Promise.resolve() : loadSchema(),
    ]);
    state.exp = info.experiment;
    $("#world-name").textContent = state.exp.name;
    state.weatherRegionSize = world.weatherRegionSize ?? 8;
    buildTerrain(world.world);
    showWorld();
  } catch (err) {
    alert(err.message);
  }
}

function startViewer() {
  stopViewer();
  state.pollTimer = setInterval(poll, POLL_MS);
  state.renderTimer = requestAnimationFrame(renderFrame);
}

function stopViewer() {
  if (state.pollTimer) clearInterval(state.pollTimer);
  if (state.renderTimer) cancelAnimationFrame(state.renderTimer);
  state.pollTimer = null;
  state.renderTimer = null;
}

async function poll() {
  if (!state.expId) return;
  try {
    const data = await api(
      `/api/experiments/${state.expId}/snapshot?afterEvent=${state.lastEventId}&afterFoodSeq=${state.lastFoodSeq}&afterResourceSeq=${state.lastResourceSeq}`,
    );
    if (data.snapshot) {
      if (state.cur && state.cur.tick !== data.snapshot.tick) {
        state.prev = state.cur;
      } else if (!state.prev && state.cur) {
        state.prev = state.cur;
      }
      state.cur = data.snapshot;
      state.lastPollAt = performance.now();
      applyFoodEntries(data.food.entries);
      state.lastFoodSeq = data.food.foodSeq;
      if (Array.isArray(data.resources.entries)) {
        applyResourceEntries(data.resources.entries);
        state.lastResourceSeq = data.resources.resourceSeq;
      }
      if (Array.isArray(data.snapshot.settlements)) state.settlements = data.snapshot.settlements;
      if (Array.isArray(data.snapshot.groups)) state.groups = data.snapshot.groups;
      if (Array.isArray(data.snapshot.conflicts)) state.conflicts = data.snapshot.conflicts;
      if (Array.isArray(data.snapshot.weather)) state.weatherOverlay = data.snapshot.weather;
      if (Array.isArray(data.snapshot.disasters)) state.disastersOverlay = data.snapshot.disasters;
      if (Array.isArray(data.snapshot.drought)) state.drought = data.snapshot.drought;
      if (Array.isArray(data.snapshot.polities)) state.polities = data.snapshot.polities;
      if (Array.isArray(data.snapshot.civilizations)) state.civilizations = data.snapshot.civilizations;
      if (Array.isArray(data.snapshot.wars)) state.wars = data.snapshot.wars;
      if (Array.isArray(data.snapshot.infrastructure)) state.infrastructure = data.snapshot.infrastructure;
      if (Array.isArray(data.snapshot.cultures)) state.cultures = data.snapshot.cultures;
      for (const ev of data.events) {
        state.lastEventId = Math.max(state.lastEventId, ev.id);
        pushEvent(ev);
        pushEffect(ev);
      }
      renderStats(data.snapshot.stats);
    }
    state.exp = data.experiment;
    updateStatusUI(data.experiment);
  } catch {
    /* transient network error — keep trying next poll */
  }
}

// ---- event feed + effects -------------------------------------------------

function pushEvent(ev) {
  state.events.unshift({ type: ev.type, day: ev.day, message: ev.message });
  if (state.events.length > 60) state.events.pop();
  renderEventFeed();
}

function renderEventFeed() {
  const feed = $("#event-feed");
  feed.innerHTML = "";
  for (const ev of state.events.slice(0, 60)) {
    const el = document.createElement("div");
    el.className = `event ev-${ev.type}`;
    el.innerHTML = `<span class="ev-day">d${ev.day}</span>${escapeHtml(ev.message)}`;
    feed.appendChild(el);
  }
}

function pushEffect(ev) {
  if (
    ev.type === "birth" ||
    ev.type === "death" ||
    ev.type === "partnership" ||
    ev.type === "trade_completed" ||
    ev.type === "agent_migrated" ||
    ev.type === "settlement_detected" ||
    ev.type === "resource_depleted"
  ) {
    const pos = ev.agentId != null ? findAgentPos(ev.agentId) : null;
    const label =
      ev.type === "birth"
        ? "+1"
        : ev.type === "death"
          ? "†"
          : ev.type === "partnership"
            ? "♥"
            : ev.type === "trade_completed"
              ? "⇄"
              : ev.type === "agent_migrated"
                ? "→"
                : ev.type === "settlement_detected"
                  ? "◎"
                  : ev.type === "resource_depleted"
                    ? "×"
                    : "";
    const color =
      ev.type === "birth"
        ? "#6fcf97"
        : ev.type === "death"
          ? "#e07a5f"
          : ev.type === "partnership"
            ? "#e5a6ff"
            : ev.type === "trade_completed"
              ? "#ff9f9f"
              : ev.type === "agent_migrated"
                ? "#7fd4ff"
                : ev.type === "settlement_detected"
                  ? "#ffd65a"
                  : ev.type === "resource_depleted"
                    ? "#b06a4a"
                    : "#ffffff";
    const px = pos ? pos.x : ev.x;
    const py = pos ? pos.y : ev.y;
    if (px == null) return;
    state.effects.push({ x: px, y: py, label, color, born: performance.now(), life: 1600 });
  }
}

function findAgentPos(id) {
  const snap = state.cur;
  if (!snap || id == null) return null;
  const i = id * 3;
  if (i + 2 >= snap.agents.length) return null;
  return { x: snap.agents[i], y: snap.agents[i + 1] };
}

// ---- terrain ---------------------------------------------------------------

function buildTerrain(world) {
  state.world = world;
  state.resources.clear();
  state.weatherRegionSize = world.weatherRegionSize ?? 8;
  const CELL = 8;
  const base = document.createElement("canvas");
  base.width = world.width * CELL;
  base.height = world.height * CELL;
  const bctx = base.getContext("2d");
  bctx.fillStyle = "#24382a";
  bctx.fillRect(0, 0, base.width, base.height);
  bctx.fillStyle = "#1c3f5c";
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      if (world.water[y * world.width + x]) bctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
  }
  state.terrainCanvas = base;

  const food = document.createElement("canvas");
  food.width = world.width * CELL;
  food.height = world.height * CELL;
  state.foodCanvas = food;
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      const v = world.food[y * world.width + x];
      if (v > 0) paintFoodCell(x, y, v);
    }
  }

  const resources = document.createElement("canvas");
  resources.width = world.width * CELL;
  resources.height = world.height * CELL;
  state.resourcesCanvas = resources;
  if (Array.isArray(world.resources)) {
    for (const node of world.resources) {
      state.resources.set(node.id, { x: node.x, y: node.y, type: node.type, quantity: node.quantity });
      paintResourceNode(node.id, node.type, node.x, node.y, node.quantity);
    }
  }
  fitCamera();
}

function paintResourceNode(id, type, x, y, quantity) {
  const ctx = state.resourcesCanvas.getContext("2d");
  const CELL = 8;
  const cx = x * CELL + CELL / 2;
  const cy = y * CELL + CELL / 2;
  ctx.clearRect(x * CELL, y * CELL, CELL, CELL);
  if (quantity <= 0) return;
  const alpha = clamp(0.3 + quantity / 40, 0.3, 1);
  if (type === "wood") {
    ctx.fillStyle = `rgba(196, 122, 63, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(cx, cy, CELL * 0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (type === "stone") {
    ctx.fillStyle = `rgba(158, 158, 170, ${alpha.toFixed(2)})`;
    ctx.fillRect(cx - CELL * 0.24, cy - CELL * 0.24, CELL * 0.48, CELL * 0.48);
  } else {
    ctx.fillStyle = `rgba(120, 190, 255, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(cx, cy, CELL * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }
}

function applyResourceEntries(entries) {
  if (!state.resourcesCanvas) return;
  for (const entry of entries) {
    for (const [id, type, quantity] of entry.changes) {
      const node = state.resources.get(id);
      if (node) {
        node.quantity = quantity;
        paintResourceNode(id, type, node.x, node.y, quantity);
      }
    }
  }
}

function paintFoodCell(x, y, value) {
  const ctx = state.foodCanvas.getContext("2d");
  const CELL = 8;
  const alpha = clamp(value / 10, 0.15, 1);
  ctx.clearRect(x * CELL, y * CELL, CELL, CELL);
  if (value > 0) {
    ctx.fillStyle = `rgba(111, 207, 151, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x * CELL + CELL / 2, y * CELL + CELL / 2, CELL * 0.38, 0, Math.PI * 2);
    ctx.fill();
  }
}

function applyFoodEntries(entries) {
  if (!state.foodCanvas) return;
  for (const entry of entries) {
    for (const [x, y, value] of entry.changes) paintFoodCell(x, y, value);
  }
}

function fitCamera() {
  const canvas = $("#world-canvas");
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const world = state.world;
  if (!world || w === 0 || h === 0) return;
  const zoom = Math.max(0.1, Math.min(w / world.width, h / world.height) * 0.94);
  state.camera.zoom = zoom;
  state.camera.x = world.width / 2;
  state.camera.y = world.height / 2;
  state.camera.fitted = true;
}

// ---- stats + status UI -----------------------------------------------------

function renderStats(s) {
  const panel = $("#stats-panel");
  if (!s) {
    panel.innerHTML = '<div class="exp-sub" style="color:var(--muted)">Waiting for the world…</div>';
    return;
  }
  const rows = [
    ["Population", s.population, true],
    ["Alive", s.living, false],
    ["Children / Adults", `${s.children} / ${s.adults}`, false],
    ["Elders", s.elders, false],
    ["Partners", s.partners, false],
    ["Families", s.families, false],
    ["Sick", s.sick, false],
    ["Migrating", s.migrating, false],
    ["Avg age", fmt(s.avgAge) + "y", false],
    ["Avg health", fmt(s.avgHealth), false],
    ["Avg hunger", fmt(s.avgHunger), false],
    ["Avg energy", fmt(s.avgEnergy), false],
    ["Food available", fmt(s.food), false],
    ["Wood / Stone", `${fmt(s.wood)} / ${fmt(s.stone)}`, false],
    ["Trades", s.trades, false],
    ["Migrations", s.migrations, false],
    ["Settlements", s.settlements, false],
    ["Births / deaths", `${s.birthsTotal} / ${s.deathsTotal}`, false],
    ["Generations", s.generations, false],
    ["Groups", s.groups, false],
    ["In groups", s.inGroups, false],
    ["Conflicts", s.conflicts, false],
    ["Languages", s.languages, false],
    ["Knowledge", s.knowledge, false],
    ["Technologies", s.technologies, false],
    ["Specialists", s.specialists, false],
    ["Infected", s.infected, false],
    ["Disasters", s.disasters, false],
    ["Polities", s.polities, false],
    ["Civilizations", s.civilizations, false],
    ["Wars", s.wars, false],
    ["Cultures", s.cultures, false],
    ["Beliefs", s.beliefs, false],
    ["Currencies", s.currencies, false],
    ["Infrastructure", s.infrastructure, false],
    ["Dynasties", s.dynasties, false],
    ["Science findings", s.scienceFindings, false],
    ["Figures", s.figures, false],
  ];
  panel.innerHTML = `<table>${rows
    .map(([l, v, big]) => `<tr><td>${l}</td><td class="${big ? "stat-big" : ""}">${v}</td></tr>`)
    .join("")}</table>`;
}

function updateStatusUI(exp) {
  $("#clock").textContent = `Day ${exp.day} · Year ${exp.year} · ${exp.speed * 10} ticks/s`;
  const status = $("#world-status");
  status.classList.toggle("running", exp.status === "running");
  status.textContent =
    exp.status === "completed"
      ? "world ended"
      : exp.status === "stopped"
        ? "stopped"
        : exp.conditionTriggered
          ? "run-until reached"
          : statusLabel(exp.status);
  $("#btn-play").textContent = exp.status === "running" ? "Pause" : "Play";
  const showResults = exp.status === "completed" || exp.status === "stopped" || exp.status === "failed" || exp.conditionTriggered;
  $("#btn-view-results").classList.toggle("hidden", !showResults);
}

// ---- canvas rendering -------------------------------------------------------

const COLORS = {
  0: "rgba(130,130,130,0.4)", // dead
  1: "#6fcf97", // wander
  2: "#f2a35c", // seekFood
  3: "#ffe066", // eat
  4: "#59b0e8", // rest
  5: "#e5a6ff", // followParent
  6: "#8ed6a8", // withFamily
  7: "#c47a3f", // gather
  8: "#7fd4ff", // travel (migrating)
  9: "#ff9f9f", // trade
};

function drawRegionOverlays(ctx, toScreen, zoom, w, h) {
  const regionR = (state.weatherRegionSize ?? 8) * 0.45 * zoom;

  // drought (rawn earth) — drawn under weather so weather colours tint it
  if (state.overlays.drought) {
    for (const [x, y] of state.drought) {
      const [sx, sy] = toScreen(x, y);
      if (sx < -regionR || sy < -regionR || sx > w + regionR || sy > h + regionR) continue;
      ctx.fillStyle = "rgba(140, 96, 40, 0.28)";
      ctx.beginPath();
      ctx.arc(sx, sy, regionR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // weather regions
  if (state.overlays.weather) {
    const WEATHER_FILL = {
      0: null, // clear — nothing
      1: "rgba(160,170,185,0.20)",
      2: "rgba(90,150,220,0.32)",
      3: "rgba(70,80,170,0.45)",
      4: "rgba(255,140,60,0.28)",
      5: "rgba(180,210,245,0.38)",
    };
    for (const [x, y, code] of state.weatherOverlay) {
      const fill = WEATHER_FILL[code];
      if (!fill) continue;
      const [sx, sy] = toScreen(x, y);
      if (sx < -regionR || sy < -regionR || sx > w + regionR || sy > h + regionR) continue;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(sx, sy, regionR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // disasters — a bold ring so they read even under weather
  if (state.overlays.disasters) {
    const DISASTER_COLOR = {
      0: "#4aa3e8", // flood
      1: "#c98a3d", // drought
      2: "#ff6b3d", // wildfire
      3: "#9b7bff", // storm
      4: "#8a8a95", // earthquake
    };
    ctx.lineWidth = Math.max(1.5, zoom * 2);
    for (const [x, y, code] of state.disastersOverlay) {
      const [sx, sy] = toScreen(x, y);
      if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
      ctx.strokeStyle = DISASTER_COLOR[code] || "#ffffff";
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(8, regionR * 0.8), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // groups — coloured territory discs with member counts
  if (state.overlays.groups) {
    const palette = ["#e5a6ff", "#7fd4ff", "#6fcf97", "#f2a35c", "#ffd65a", "#ff9f9f", "#9b7bff"];
    for (const g of state.groups) {
      const [sx, sy] = toScreen(g[1], g[2]);
      if (sx < -80 || sy < -80 || sx > w + 80 || sy > h + 80) continue;
      const color = palette[g[0] % palette.length];
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = Math.max(1, zoom * 1.6);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(6, 14 * zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = color;
      ctx.font = `${Math.max(9, 10 * zoom)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(String(g[3]), sx, sy - Math.max(7, 15 * zoom));
    }
  }

  // conflicts — stage-coded markers
  if (state.overlays.conflicts) {
    const STAGE_COLOR = {
      0: "#b8b8c4", // tension
      1: "#ffd65a", // dispute
      2: "#f2a35c", // threat
      3: "#ff5b5b", // confrontation
    };
    for (const c of state.conflicts) {
      const [sx, sy] = toScreen(c[1], c[2]);
      if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
      ctx.strokeStyle = STAGE_COLOR[c[3]] || "#ffffff";
      ctx.lineWidth = Math.max(1.5, zoom * 1.8);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(5, 11 * zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - 3, sy - 3);
      ctx.lineTo(sx + 3, sy + 3);
      ctx.moveTo(sx + 3, sy - 3);
      ctx.lineTo(sx - 3, sy + 3);
      ctx.stroke();
    }
  }

  // cultures — soft coloured halos with member counts
  if (state.overlays.cultures) {
    const CULTURE_PALETTE = ["#b48dff", "#4ad0ff", "#7bff9e", "#ffb86c", "#ff7a8a", "#ffe36e", "#9dffb0", "#ff9ec8"];
    for (const c of state.cultures) {
      const [sx, sy] = toScreen(c[1], c[2]);
      if (sx < -60 || sy < -60 || sx > w + 60 || sy > h + 60) continue;
      ctx.fillStyle = CULTURE_PALETTE[c[0] % CULTURE_PALETTE.length];
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(10, 22 * zoom), 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = CULTURE_PALETTE[c[0] % CULTURE_PALETTE.length];
      ctx.lineWidth = Math.max(1.5, zoom * 1.8);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(10, 22 * zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = CULTURE_PALETTE[c[0] % CULTURE_PALETTE.length];
      ctx.font = `${Math.max(9, 10 * zoom)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(String(c[3]), sx, sy - Math.max(12, 24 * zoom));
    }
  }

  // infrastructure — small glyphs for roads, storage, wells, bridges, irrigation
  if (state.overlays.infrastructure) {
    const INF_COLOR = {
      0: "#c9b37e", // road
      1: "#e0c060", // storage
      2: "#7fd4ff", // well
      3: "#8a6f5c", // bridge
      4: "#9be08a", // irrigation
    };
    for (const i of state.infrastructure) {
      const [sx, sy] = toScreen(i[1], i[2]);
      if (sx < -30 || sy < -30 || sx > w + 30 || sy > h + 30) continue;
      ctx.fillStyle = INF_COLOR[i[0]] || "#c9b37e";
      const r = Math.max(3, 5 * zoom);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,0.35)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  // polities — large territory rings with population
  if (state.overlays.polities) {
    const POLITY_PALETTE = ["#7fd4ff", "#ffb86c", "#9b7bff", "#6fcf97", "#ff7a8a"];
    for (const p of state.polities) {
      const [sx, sy] = toScreen(p[1], p[2]);
      if (sx < -120 || sy < -120 || sx > w + 120 || sy > h + 120) continue;
      const color = POLITY_PALETTE[p[0] % POLITY_PALETTE.length];
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, zoom * 2.4);
      ctx.setLineDash([10 * zoom, 6 * zoom]);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(14, 30 * zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.font = `${Math.max(9, 11 * zoom)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(String(p[3]), sx, sy - Math.max(16, 32 * zoom));
    }
  }

  // civilizations — double rings, unmistakable
  if (state.overlays.civilizations) {
    for (const c of state.civilizations) {
      const [sx, sy] = toScreen(c[1], c[2]);
      if (sx < -120 || sy < -120 || sx > w + 120 || sy > h + 120) continue;
      ctx.strokeStyle = "rgba(255, 214, 90, 0.95)";
      ctx.lineWidth = Math.max(2, zoom * 2.4);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(18, 36 * zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255, 214, 90, 0.5)";
      ctx.lineWidth = Math.max(1.5, zoom * 1.6);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(12, 26 * zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = "#ffd65a";
      ctx.font = `${Math.max(9, 11 * zoom)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(String(c[3]), sx, sy - Math.max(20, 38 * zoom));
    }
  }

  // wars — crossed markers with a pulsing outer ring (days at war)
  if (state.overlays.wars) {
    for (const wr of state.wars) {
      const [sx, sy] = toScreen(wr[1], wr[2]);
      if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
      ctx.strokeStyle = "#ff5b5b";
      ctx.lineWidth = Math.max(2, zoom * 2.2);
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(8, 16 * zoom), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(sx - 5, sy - 5);
      ctx.lineTo(sx + 5, sy + 5);
      ctx.moveTo(sx + 5, sy - 5);
      ctx.lineTo(sx - 5, sy + 5);
      ctx.stroke();
      ctx.fillStyle = "#ff5b5b";
      ctx.font = `${Math.max(9, 10 * zoom)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(`d${wr[3]}`, sx, sy - Math.max(10, 18 * zoom));
    }
  }
}

function renderFrame(now) {
  state.renderTimer = requestAnimationFrame(renderFrame);
  const canvas = $("#world-canvas");
  if (!canvas.clientWidth) return;
  if (!state.camera.fitted) fitCamera();
  const ctx = canvas.getContext("2d");
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const cam = state.camera;
  if (state.followId != null) {
    const pos = findAgentPos(state.followId);
    if (pos) {
      cam.x = pos.x;
      cam.y = pos.y;
    }
  }

  const zoom = cam.zoom;
  const toScreen = (wx, wy) => [(wx - cam.x) * zoom + w / 2, (wy - cam.y) * zoom + h / 2];

  // terrain + food + resources (blit offscreen canvases)
  if (state.terrainCanvas) {
    ctx.imageSmoothingEnabled = false;
    const cellPx = 8 * zoom;
    const [ox, oy] = toScreen(0, 0);
    ctx.drawImage(state.terrainCanvas, ox, oy, state.world.width * cellPx, state.world.height * cellPx);
    if (state.overlays.food) {
      ctx.drawImage(state.foodCanvas, ox, oy, state.world.width * cellPx, state.world.height * cellPx);
    }
    if (state.overlays.resources && state.resourcesCanvas) {
      ctx.drawImage(state.resourcesCanvas, ox, oy, state.world.width * cellPx, state.world.height * cellPx);
    }
  }

  drawRegionOverlays(ctx, toScreen, zoom, w, h);

  // settlement markers
  for (const s of state.settlements) {
    const [sx, sy] = toScreen(s[1], s[2]);
    if (sx < -40 || sy < -40 || sx > w + 40 || sy > h + 40) continue;
    ctx.strokeStyle = "rgba(255, 214, 90, 0.9)";
    ctx.lineWidth = Math.max(1, zoom * 1.2);
    ctx.beginPath();
    ctx.arc(sx, sy, Math.max(5, 12 * zoom), 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = "rgba(255, 214, 90, 0.85)";
    ctx.font = `${Math.max(9, 10 * zoom)}px sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(String(s[3]), sx, sy - Math.max(7, 14 * zoom));
  }

  // migration line for the selected agent
  if (state.selectedId != null && state.selectedMigration) {
    const pos = findAgentPos(state.selectedId);
    if (pos) {
      const [sx, sy] = toScreen(pos.x, pos.y);
      const [tx, ty] = toScreen(state.selectedMigration.x, state.selectedMigration.y);
      ctx.strokeStyle = "rgba(127, 212, 255, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(tx, ty);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(tx, ty, Math.max(2, 3 * zoom), 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // agents (interpolated between the last two snapshots)
  const alpha = state.prev && state.cur ? clamp((now - state.lastPollAt) / POLL_MS, 0, 1) : 1;
  const usePrev = state.prev && state.cur && state.prev.tick !== state.cur.tick;
  const agents = state.cur ? state.cur.agents : null;
  if (agents) {
    for (let i = 0; i < agents.length; i += 3) {
      let x = agents[i];
      let y = agents[i + 1];
      const flags = agents[i + 2];
      if (usePrev && i < state.prev.agents.length) {
        x = lerp(state.prev.agents[i], x, alpha);
        y = lerp(state.prev.agents[i + 1], y, alpha);
      }
      const alive = (flags & 1) === 1;
      const sick = (flags & 2) === 2;
      const child = (flags & 8) === 8;
      const partner = (flags & 16) === 16;
      const diseased = (flags & 1024) === 1024;
      const sCode = flags >> 6;
      const [sx, sy] = toScreen(x, y);
      if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) continue;
      const color = COLORS[sCode] || COLORS[0];
      const r = Math.max(1.4, 4 * zoom) * (child ? 0.68 : 1);
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      if (alive) {
        if (partner) {
          ctx.strokeStyle = "rgba(255,255,255,0.75)";
          ctx.lineWidth = Math.max(1, zoom);
          ctx.stroke();
        }
        if (sick) {
          ctx.strokeStyle = "#f2c14e";
          ctx.lineWidth = Math.max(1.5, zoom * 1.4);
          ctx.beginPath();
          ctx.arc(sx, sy, r + 1.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (diseased) {
          ctx.strokeStyle = "#ff5b5b";
          ctx.lineWidth = Math.max(1.5, zoom * 1.4);
          ctx.beginPath();
          ctx.arc(sx, sy, r + 2.8, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (state.selectedId === i / 3) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(sx, sy, r + 3, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }

  // floating effects
  const aliveEffects = [];
  for (const ef of state.effects) {
    const age = now - ef.born;
    if (age > ef.life) continue;
    const [sx, sy] = toScreen(ef.x, ef.y);
    ctx.font = `${Math.max(10, 13 * zoom)}px sans-serif`;
    ctx.fillStyle = ef.color;
    ctx.globalAlpha = 1 - age / ef.life;
    ctx.textAlign = "center";
    ctx.fillText(ef.label, sx, sy - 14 - age * 0.02);
    ctx.globalAlpha = 1;
    aliveEffects.push(ef);
  }
  state.effects = aliveEffects;
}

// ---- input ----------------------------------------------------------------

function setupWorldInput() {
  const canvas = $("#world-canvas");

  canvas.addEventListener("pointerdown", (e) => {
    state.pointer.down = true;
    state.pointer.moved = 0;
    state.pointer.x = e.clientX;
    state.pointer.y = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!state.pointer.down) return;
    const dx = e.clientX - state.pointer.x;
    const dy = e.clientY - state.pointer.y;
    state.pointer.moved += Math.abs(dx) + Math.abs(dy);
    state.pointer.x = e.clientX;
    state.pointer.y = e.clientY;
    state.camera.x -= dx / state.camera.zoom;
    state.camera.y -= dy / state.camera.zoom;
    state.camera.fitted = false;
  });
  canvas.addEventListener("pointerup", (e) => {
    state.pointer.down = false;
    if (state.pointer.moved < 5) pickAgent(e.clientX, e.clientY);
  });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const wx = (mx - canvas.clientWidth / 2) / state.camera.zoom + state.camera.x;
      const wy = (my - canvas.clientHeight / 2) / state.camera.zoom + state.camera.y;
      const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
      state.camera.zoom = clamp(state.camera.zoom * factor, 0.1, 12);
      state.camera.x = wx - (mx - canvas.clientWidth / 2) / state.camera.zoom;
      state.camera.y = wy - (my - canvas.clientHeight / 2) / state.camera.zoom;
      state.camera.fitted = false;
    },
    { passive: false },
  );

  document.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.code === "Space") {
      e.preventDefault();
      togglePlay();
    } else if (e.key === "d") {
      toggleDebug();
    } else if (e.key === "Escape") {
      $("#inspector").classList.add("hidden");
      $("#results-modal").classList.add("hidden");
      $("#runtime-modal").classList.add("hidden");
    } else if (e.key === "Enter") {
      if (state.selectedId != null) state.followId = state.selectedId;
    }
  });
}

function pickAgent(clientX, clientY) {
  const canvas = $("#world-canvas");
  const rect = canvas.getBoundingClientRect();
  const mx = clientX - rect.left;
  const my = clientY - rect.top;
  const wx = (mx - canvas.clientWidth / 2) / state.camera.zoom + state.camera.x;
  const wy = (my - canvas.clientHeight / 2) / state.camera.zoom + state.camera.y;
  const snap = state.cur;
  if (!snap) return;
  let best = null;
  let bestDist = 10 / state.camera.zoom;
  for (let i = 0; i < snap.agents.length; i += 3) {
    const flags = snap.agents[i + 2];
    if ((flags & 1) !== 1) continue; // skip dead
    const dx = snap.agents[i] - wx;
    const dy = snap.agents[i + 1] - wy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < bestDist) {
      bestDist = dist;
      best = i / 3;
    }
  }
  if (best != null) {
    state.selectedId = best;
    state.followId = null;
    showInspector(best);
  }
}

// ---- controls -------------------------------------------------------------

function setupOverlayToggles() {
  document.querySelectorAll("[data-overlay]").forEach((btn) => {
    const key = btn.dataset.overlay;
    btn.classList.toggle("selected", !!state.overlays[key]);
    btn.addEventListener("click", () => {
      state.overlays[key] = !state.overlays[key];
      btn.classList.toggle("selected", state.overlays[key]);
    });
  });
}

function togglePlay() {
  if (!state.expId) return;
  const running = state.exp && state.exp.status === "running";
  const action = running ? "pause" : "start";
  api(`/api/experiments/${state.expId}/${action}`, { method: "POST" }).then((data) => {
    state.exp = data.experiment;
    updateStatusUI(data.experiment);
  });
}

async function onStep() {
  if (!state.expId) return;
  const data = await api(`/api/experiments/${state.expId}/step`, {
    method: "POST",
    body: JSON.stringify({ ticks: 24 }),
  });
  state.exp = data.experiment;
  state.cur = data.snapshot;
  state.lastPollAt = performance.now();
  updateStatusUI(data.experiment);
}

async function onRestart() {
  if (!state.expId) return;
  state.prev = null;
  state.cur = null;
  state.lastEventId = -1;
  state.lastFoodSeq = 0;
  state.events = [];
  state.effects = [];
  renderEventFeed();
  renderStats(null);
  const data = await api(`/api/experiments/${state.expId}/restart`, { method: "POST" });
  state.exp = data.experiment;
  state.camera.fitted = false;
  const { world, weatherRegionSize } = await api(`/api/experiments/${state.expId}/world`);
  state.weatherRegionSize = weatherRegionSize ?? 8;
  buildTerrain(world);
  updateStatusUI(data.experiment);
}

function setupSpeedButtons() {
  const row = $("#speed-row");
  const speeds = [1, 5, 10, 20, 50];
  for (const s of speeds) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip" + (s === 10 ? " selected" : "");
    btn.textContent = s === 1 ? "1×" : `${s}×`;
    btn.title = `${s * 10} ticks/second`;
    btn.dataset.speed = String(s);
    btn.addEventListener("click", () => {
      api(`/api/experiments/${state.expId}/speed`, { method: "POST", body: JSON.stringify({ speed: s }) }).then(
        (data) => {
          state.exp = data.experiment;
          row.querySelectorAll(".chip").forEach((c) => c.classList.toggle("selected", Number(c.dataset.speed) === s));
          updateStatusUI(data.experiment);
        },
      );
    });
    row.appendChild(btn);
  }
}

function setupWorldButtons() {
  $("#back-to-lab").addEventListener("click", showLab);
  $("#btn-play").addEventListener("click", togglePlay);
  $("#btn-step").addEventListener("click", onStep);
  $("#btn-restart").addEventListener("click", onRestart);
  $("#btn-view-results").addEventListener("click", async () => {
    const data = await api(`/api/experiments/${state.expId}/results`);
    saveHistory({
      id: state.expId,
      name: $("#world-name").textContent,
      date: Date.now(),
      result: data.result,
      timeline: data.timeline,
    });
    renderHistory();
    showResultsModal($("#world-name").textContent, data.result, data.timeline);
  });
  $("#close-results").addEventListener("click", () => $("#results-modal").classList.add("hidden"));
  $("#btn-runtime").addEventListener("click", openRuntimeModal);
  $("#close-runtime").addEventListener("click", () => $("#runtime-modal").classList.add("hidden"));
  $("#btn-debug").addEventListener("click", toggleDebug);
}

// ---- inspector -------------------------------------------------------------

async function showInspector(id) {
  try {
    const { agent } = await api(`/api/experiments/${state.expId}/agent/${id}`);
    const box = $("#inspector");
    const rel = agent.relationships
      .slice(0, 8)
      .map((r) => `<li>#${r.agentId} · ${r.type} · ${r.strength}</li>`)
      .join("");
    const mem = agent.memories
      .slice(0, 6)
      .map((m) => `<div class="mem">d${m.day} · ${m.type} · ${m.description}</div>`)
      .join("");
    const children = agent.children.map((c) => `#${c.id} (${c.sex}, age ${c.age})`).join(", ") || "none";
    const parents = agent.parents.map((p) => `#${p.id} (${p.alive ? "alive" : "dead"})`).join(", ") || "none";
    const inventory = agent.inventory && agent.inventory.length
      ? agent.inventory.map((i) => `${i.type}: ${i.quantity}`).join(", ")
      : "empty";
    const tradePartners = agent.tradePartners && agent.tradePartners.length
      ? agent.tradePartners.map((t) => `#${t.agentId} ×${t.trades}`).join(", ")
      : "none";
    const trust = agent.trust && agent.trust.length
      ? agent.trust.map((t) => `#${t.agentId}: ${t.trust}`).join(", ")
      : "none";
    const skills = agent.skills && agent.skills.length
      ? agent.skills.map((sk) => `${sk.key}: ${sk.level}`).join(", ")
      : "none";
    const knowledge = agent.knowledge && agent.knowledge.length ? agent.knowledge.join(", ") : "none";
    const technologies = agent.technologies && agent.technologies.length ? agent.technologies.join(", ") : "none";
    const languages = agent.languages && agent.languages.length ? agent.languages.join(", ") : "none";
    const immunities = agent.immunities && agent.immunities.length ? agent.immunities.join(", ") : "none";
    state.selectedMigration = agent.migration || null;
    box.innerHTML = `
      <button class="btn close">✕</button>
      <h3>#${agent.id} · ${agent.sex} ${agent.alive ? "" : "(dead)"}</h3>
      <div class="section">
        <div class="kv"><span>Stage</span><span>${agent.stage}${agent.sick ? " · sick" : ""}</span></div>
        <div class="kv"><span>Status</span><span>${agent.status}</span></div>
        <div class="kv"><span>Age</span><span>${fmt(agent.age)}y</span></div>
        <div class="kv"><span>Health</span><span>${fmt(agent.health)}</span></div>
        <div class="kv"><span>Hunger</span><span>${fmt(agent.hunger)}</span></div>
        <div class="kv"><span>Energy</span><span>${fmt(agent.energy)}</span></div>
        <div class="kv"><span>Position</span><span>${agent.position.x.toFixed(1)}, ${agent.position.y.toFixed(1)}</span></div>
        ${agent.region ? `<div class="kv"><span>Region</span><span>${escapeHtml(agent.region)}</span></div>` : ""}
      </div>
      <div class="section"><div class="section-title">Carrying</div>
        <div class="kv"><span>Inventory</span><span>${inventory}</span></div>
        <div class="kv"><span>Trade partners</span><span>${tradePartners}</span></div>
        ${agent.migration ? `<div class="kv"><span>Migration</span><span>heading to ${agent.migration.x.toFixed(1)}, ${agent.migration.y.toFixed(1)}</span></div>` : ""}
      </div>
      <div class="section"><div class="section-title">Society</div>
        <div class="kv"><span>Group</span><span>${agent.groupId != null ? escapeHtml(agent.groupName || `Group #${agent.groupId}`) : "none"}</span></div>
        <div class="kv"><span>Trust</span><span>${trust}</span></div>
      </div>
      <div class="section"><div class="section-title">Civilization & culture</div>
        <div class="kv"><span>Polity</span><span>${agent.polity ? escapeHtml(agent.polity.name) : "none"}</span></div>
        <div class="kv"><span>Civilization</span><span>${agent.civilization ? escapeHtml(agent.civilization.name) : "none"}</span></div>
        <div class="kv"><span>Culture</span><span>${agent.culture ? escapeHtml(agent.culture.name) : "none"}</span></div>
        <div class="kv"><span>Belief</span><span>${agent.belief ? escapeHtml(agent.belief.name) : "none"}</span></div>
        <div class="kv"><span>Social class</span><span>${escapeHtml(agent.socialClass || "none")}</span></div>
        <div class="kv"><span>Education</span><span>${fmt(agent.education ?? 0)}</span></div>
        ${agent.dynastyId != null ? `<div class="kv"><span>Dynasty</span><span>Dynasty #${agent.dynastyId}</span></div>` : ""}
      </div>
      <div class="section"><div class="section-title">Wealth & finance</div>
        <div class="kv"><span>Wealth</span><span>${fmt(agent.wealth ?? 0)}</span></div>
        <div class="kv"><span>Property</span><span>${fmt(agent.property ?? 0)}</span></div>
        <div class="kv"><span>Savings</span><span>${fmt(agent.savings ?? 0)}</span></div>
        <div class="kv"><span>Debt</span><span>${fmt(agent.debt ?? 0)}</span></div>
      </div>
      <div class="section"><div class="section-title">Science</div>
        <div class="kv"><span>Findings</span><span>${agent.science && agent.science.length ? escapeHtml(agent.science.join(", ")) : "none"}</span></div>
      </div>
      <div class="section"><div class="section-title">Skills & knowledge</div>
        <div class="kv"><span>Skills</span><span>${skills}</span></div>
        <div class="kv"><span>Knowledge</span><span>${escapeHtml(knowledge)}</span></div>
        <div class="kv"><span>Technologies</span><span>${escapeHtml(technologies)}</span></div>
        <div class="kv"><span>Languages</span><span>${escapeHtml(languages)}</span></div>
      </div>
      <div class="section"><div class="section-title">Health & disease</div>
        ${agent.disease ? `<div class="kv"><span>Disease</span><span>${escapeHtml(agent.disease.name)} · severity ${agent.disease.severity} · mortality ${agent.disease.mortality}%</span></div>` : `<div class="kv"><span>Disease</span><span>none</span></div>`}
        <div class="kv"><span>Immunities</span><span>${escapeHtml(immunities)}</span></div>
      </div>
      <div class="section"><div class="section-title">Traits</div>
        <div class="kv"><span>Health</span><span>${fmt(agent.traits.health)}</span></div>
        <div class="kv"><span>Hunger resistance</span><span>${fmt(agent.traits.hungerResistance)}</span></div>
        <div class="kv"><span>Movement</span><span>${fmt(agent.traits.movement)}</span></div>
        <div class="kv"><span>Energy</span><span>${fmt(agent.traits.energy)}</span></div>
        <div class="kv"><span>Fertility</span><span>${fmt(agent.traits.fertility)}</span></div>
      </div>
      <div class="section"><div class="section-title">Family</div>
        <div class="kv"><span>Parents</span><span>${parents}</span></div>
        <div class="kv"><span>Partner</span><span>${agent.partner ? `#${agent.partner.id}` : "none"}</span></div>
        <div class="kv"><span>Children</span><span>${children}</span></div>
        <div class="kv"><span>Generation</span><span>${agent.generation}</span></div>
      </div>
      ${rel ? `<div class="section"><div class="section-title">Relationships</div><ul>${rel}</ul></div>` : ""}
      ${mem ? `<div class="section"><div class="section-title">Recent memories</div>${mem}</div>` : ""}
      <div class="section"><div class="section-title">Follow</div>
        <button class="btn" id="follow-agent" type="button">Follow this person</button>
      </div>`;
    box.classList.remove("hidden");
    box.querySelector(".close").addEventListener("click", () => box.classList.add("hidden"));
    box.querySelector("#follow-agent").addEventListener("click", () => {
      state.followId = id;
      box.classList.add("hidden");
    });
  } catch {
    /* agent may have vanished — ignore */
    state.selectedMigration = null;
  }
}

// ---- results modal ---------------------------------------------------------

function drawTimelineChart(canvas, timeline) {
  const ctx = canvas.getContext("2d");
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!timeline.length) return;
  const maxPop = Math.max(...timeline.map((p) => p.population), 1);
  const maxFood = Math.max(...timeline.map((p) => p.food), 1);
  const maxWood = Math.max(...timeline.map((p) => p.wood ?? 0), 1);
  const maxGroups = Math.max(...timeline.map((p) => p.groups ?? 0), 1);
  const maxKnowledge = Math.max(...timeline.map((p) => p.knowledge ?? 0), 1);
  const maxInfected = Math.max(...timeline.map((p) => p.infected ?? 0), 1);
  const maxCiv = Math.max(...timeline.map((p) => p.civilizations ?? 0), 1);
  const maxPol = Math.max(...timeline.map((p) => p.polities ?? 0), 1);
  const maxWars = Math.max(...timeline.map((p) => p.wars ?? 0), 1);
  const maxCultures = Math.max(...timeline.map((p) => p.cultures ?? 0), 1);
  const maxCurrencies = Math.max(...timeline.map((p) => p.currencies ?? 0), 1);
  const pad = 8;
  const plotW = w - pad * 2;
  const plotH = h - pad * 2;
  const last = timeline.length - 1;

  ctx.strokeStyle = "#2c3d30";
  ctx.beginPath();
  ctx.moveTo(pad, pad);
  ctx.lineTo(pad, pad + plotH);
  ctx.lineTo(pad + plotW, pad + plotH);
  ctx.stroke();

  const xOf = (i) => pad + (i / last) * plotW;
  const drawLine = (key, color, max) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    timeline.forEach((p, i) => {
      const y = pad + plotH - ((p[key] ?? 0) / max) * plotH;
      i ? ctx.lineTo(xOf(i), y) : ctx.moveTo(xOf(i), y);
    });
    ctx.stroke();
  };
  drawLine("population", "#6fcf97", maxPop);
  drawLine("food", "#e0a34e", maxFood);
  drawLine("wood", "#c47a3f", maxWood);
  drawLine("stone", "#b6b6c2", maxWood);
  drawLine("groups", "#e5a6ff", maxGroups);
  drawLine("knowledge", "#7fd4ff", maxKnowledge);
  drawLine("infected", "#ff5b5b", maxInfected);
  drawLine("civilizations", "#ffd65a", maxCiv);
  drawLine("polities", "#b48dff", maxPol);
  drawLine("wars", "#ff7a8a", maxWars);
  drawLine("cultures", "#4ad0ff", maxCultures);
  drawLine("currencies", "#9be08a", maxCurrencies);

  ctx.fillStyle = "#88a08c";
  ctx.font = "10px sans-serif";
  ctx.fillText(
    "green: population · orange: food · brown: wood · gray: stone · pink: groups · blue: knowledge · red: infected · yellow: civilizations · purple: polities · rose: wars · cyan: cultures · mint: currencies",
    pad,
    h - 2,
  );
}

function showResultsModal(name, result, timeline) {
  const content = $("#results-content");
  const dom = document.createElement("div");
  const cause = result.deathCauses;
  dom.innerHTML = `
    <div class="panel-title" style="margin-top:4px">${escapeHtml(name)}</div>
    <div class="result-grid">
      <div class="result-card"><div class="rc-value">${fmt(result.durationYears)}y</div><div class="rc-label">duration</div></div>
      <div class="result-card"><div class="rc-value">${result.finalLiving} / ${result.finalPopulation}</div><div class="rc-label">alive / ever born</div></div>
      <div class="result-card"><div class="rc-value">${result.births}</div><div class="rc-label">births</div></div>
      <div class="result-card"><div class="rc-value">${result.deaths}</div><div class="rc-label">deaths</div></div>
      <div class="result-card"><div class="rc-value">${result.generations}</div><div class="rc-label">generations</div></div>
      <div class="result-card"><div class="rc-value">${fmt(result.avgLifespan)}y</div><div class="rc-label">avg lifespan</div></div>
      <div class="result-card"><div class="rc-value">${result.families}</div><div class="rc-label">families</div></div>
      <div class="result-card"><div class="rc-value">${result.trades}</div><div class="rc-label">trades</div></div>
      <div class="result-card"><div class="rc-value">${result.migrations}</div><div class="rc-label">migrations</div></div>
      <div class="result-card"><div class="rc-value">${result.settlements}</div><div class="rc-label">settlements</div></div>
      <div class="result-card"><div class="rc-value">${result.settlementFormations} / ${result.settlementDissolutions}</div><div class="rc-label">formed / dissolved</div></div>
      <div class="result-card"><div class="rc-value">${result.groups}</div><div class="rc-label">groups now</div></div>
      <div class="result-card"><div class="rc-value">${result.groupFormations} / ${result.groupDissolutions}</div><div class="rc-label">groups formed / dissolved</div></div>
      <div class="result-card"><div class="rc-value">${result.conflicts}</div><div class="rc-label">conflicts open</div></div>
      <div class="result-card"><div class="rc-value">${result.knowledge}</div><div class="rc-label">knowledge held</div></div>
      <div class="result-card"><div class="rc-value">${result.technologies}</div><div class="rc-label">technologies</div></div>
      <div class="result-card"><div class="rc-value">${result.languages}</div><div class="rc-label">languages formed</div></div>
      <div class="result-card"><div class="rc-value">${result.diseaseOutbreaks}</div><div class="rc-label">outbreaks</div></div>
      <div class="result-card"><div class="rc-value">${result.disasterEvents}</div><div class="rc-label">disasters</div></div>
      <div class="result-card"><div class="rc-value">${result.civilizations}</div><div class="rc-label">civilizations</div></div>
      <div class="result-card"><div class="rc-value">${result.polities}</div><div class="rc-label">polities</div></div>
      <div class="result-card"><div class="rc-value">${result.wars}</div><div class="rc-label">wars</div></div>
      <div class="result-card"><div class="rc-value">${result.cultures}</div><div class="rc-label">cultures</div></div>
      <div class="result-card"><div class="rc-value">${result.beliefs}</div><div class="rc-label">belief systems</div></div>
      <div class="result-card"><div class="rc-value">${result.currencies}</div><div class="rc-label">currencies</div></div>
      <div class="result-card"><div class="rc-value">${result.dynasties}</div><div class="rc-label">dynasties</div></div>
      <div class="result-card"><div class="rc-value">${result.scienceFindings}</div><div class="rc-label">science findings</div></div>
      <div class="result-card"><div class="rc-value">${result.figures}</div><div class="rc-label">historical figures</div></div>
      <div class="result-card"><div class="rc-value">${result.historyEntries}</div><div class="rc-label">history entries</div></div>
      <div class="result-card"><div class="rc-value">${result.snapshots}</div><div class="rc-label">world snapshots</div></div>
      <div class="result-card"><div class="rc-value">${fmt(result.foodRemaining)}</div><div class="rc-label">food left</div></div>
      <div class="result-card"><div class="rc-value">${fmt(result.resourcesRemaining.wood)}</div><div class="rc-label">wood left</div></div>
      <div class="result-card"><div class="rc-value">${fmt(result.resourcesRemaining.stone)}</div><div class="rc-label">stone left</div></div>
    </div>
    <div class="death-causes">
      <span class="chip">starvation: ${cause.starvation}</span>
      <span class="chip">hardship: ${cause.healthReachedZero}</span>
      <span class="chip">old age: ${cause.oldAge}</span>
      <span class="chip">disease: ${cause.disease ?? 0}</span>
      <span class="chip">conflict: ${cause.conflict ?? 0}</span>
      <span class="chip">dominant: ${result.dominantDeathCause}</span>
    </div>
    <canvas id="timeline-chart"></canvas>`;
  content.innerHTML = "";
  content.appendChild(dom);
  $("#results-modal").classList.remove("hidden");
  const canvas = dom.querySelector("#timeline-chart");
  requestAnimationFrame(() => drawTimelineChart(canvas, timeline));
}

// ---- runtime tuning --------------------------------------------------------

function openRuntimeModal() {
  const content = $("#runtime-content");
  content.innerHTML = '<div class="exp-sub" style="color:var(--muted)">Loading…</div>';
  $("#runtime-modal").classList.remove("hidden");
  (async () => {
    const cfg = await api(`/api/experiments/${state.expId}/config`);
    const form = document.createElement("div");
    const overrides = {};
    const status = document.createElement("div");
    status.className = "runtime-status";
    for (const group of state.schema.groups) {
      const fields = state.schema.fields.filter((f) => f.group === group.key && f.runtime);
      if (!fields.length) continue;
      const div = document.createElement("div");
      div.className = "schema-group";
      div.innerHTML = `<div class="group-label">${group.label}</div>`;
      for (const f of fields) {
        const row = document.createElement("label");
        row.className = "runtime-field";
        row.innerHTML = `
          <span class="rt-label" title="${f.description}">${f.label} <span class="f-tag">${f.type === "percent" ? "%" : ""}</span></span>
          <input type="number" step="${f.step}" min="${f.min}" max="${f.max}" value="${f.default}" data-key="${f.key}" />`;
        const input = row.querySelector("input");
        // client value for the current config value
        const current = cfg.config[f.key];
        input.value = f.type === "percent" ? Number((current * f.scale).toFixed(2)) : current;
        div.appendChild(row);
        input.addEventListener("change", () => {
          overrides[f.key] = Number(input.value) / f.scale;
        });
      }
      form.appendChild(div);
    }
    if (!form.children.length) {
      form.innerHTML = '<div class="exp-sub" style="color:var(--muted)">No tunable settings.</div>';
    }
    content.innerHTML = "";
    content.appendChild(form);
    content.appendChild(status);

    const applyBtn = document.createElement("button");
    applyBtn.className = "btn primary";
    applyBtn.type = "button";
    applyBtn.textContent = "Apply to running world";
    applyBtn.addEventListener("click", async () => {
      if (Object.keys(overrides).length === 0) {
        status.textContent = "Nothing changed yet.";
        return;
      }
      try {
        const res = await api(`/api/experiments/${state.expId}/config`, {
          method: "POST",
          body: JSON.stringify({ overrides }),
        });
        const parts = [];
        if (res.applied.length) parts.push(`applied: ${res.applied.join(", ")}`);
        if (res.rejected.length) parts.push(`rejected: ${res.rejected.join(", ")}`);
        status.textContent = parts.join(" · ") || "No changes applied.";
      } catch (err) {
        status.textContent = err.message;
      }
    });
    const applyRow = document.createElement("div");
    applyRow.className = "runtime-apply-row";
    applyRow.appendChild(applyBtn);
    content.appendChild(applyRow);
  })();
}

// ---- debug overlay ---------------------------------------------------------

function toggleDebug() {
  state.debugOn = !state.debugOn;
  const overlay = $("#debug-overlay");
  overlay.classList.toggle("hidden", !state.debugOn);
  if (state.debugOn) refreshDebug();
}

async function refreshDebug() {
  if (!state.debugOn || !state.expId) return;
  try {
    const [metricsData, cfg] = await Promise.all([
      api(`/api/experiments/${state.expId}/metrics`),
      api(`/api/experiments/${state.expId}/config`),
    ]);
    const m = metricsData.metrics;
    const configLines = Object.entries(cfg.config)
      .filter(([k]) => k !== "interactionGrowth")
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n");
    $("#debug-overlay").textContent =
      `tick ${state.cur ? state.cur.tick : "—"} · day ${m.day} · year ${m.year}\n` +
      `living ${m.population} / total ${m.populationTotal} · gen ${m.generations}\n` +
      `food ${m.food} · wood ${m.wood ?? 0} · stone ${m.stone ?? 0}\n` +
      `sick ${m.sick} · children ${m.children} · trades ${m.trades ?? 0} · migrations ${m.migrations ?? 0} · settlements ${m.settlements ?? 0}\n` +
      `groups ${m.groups ?? 0} · conflicts ${m.conflicts ?? 0} · languages ${m.languages ?? 0}\n` +
      `knowledge ${m.knowledge ?? 0} · technologies ${m.technologies ?? 0} · infected ${m.infected ?? 0} · disasters ${m.disasters ?? 0}\n\n` +
      `--- config ---\n${configLines}`;
  } catch {
    /* ignore */
  }
}

// ---- init ------------------------------------------------------------------

function init() {
  setupLab();
  setupWorldButtons();
  setupSpeedButtons();
  setupWorldInput();
  setupOverlayToggles();
  loadSchema().then(() => {
    refreshExperiments();
    renderHistory();
  });
}

// poll also drives the debug overlay when open
const _origPoll = poll;
poll = async function () {
  await _origPoll();
  if (state.debugOn) refreshDebug();
};

document.addEventListener("DOMContentLoaded", init);

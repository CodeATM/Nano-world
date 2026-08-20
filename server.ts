/**
 * server.ts — The viewer + experiment lab backend.
 *
 * A zero-dependency HTTP server (node:http) that:
 *   - serves the static UI from public/
 *   - exposes a small REST API for the Experiment Lab
 *   - paces running experiments with a 100ms pump
 *
 * The simulation is ALWAYS authoritative: every endpoint either runs the
 * engine or reads its state. The UI is a pure observer.
 *
 * Run: `npm start`  (or `node server.ts`)
 */

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, extname, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CONFIG_SCHEMA } from "./config-schema.ts";
import { ExperimentRegistry } from "./experiment.ts";
import type { Server, ServerResponse, IncomingMessage } from "node:http";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC_DIR = join(ROOT, "public");
/** Built React client (client/dist) is preferred when present; public/ remains
 *  the V1 static viewer fallback so the old lab UI keeps working unchanged. */
const CLIENT_DIR = join(ROOT, "client", "dist");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
};

// ---- helpers ---------------------------------------------------------------

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) reject(new Error("body too large"));
    });
    req.on("end", () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch {
        reject(new Error("invalid json"));
      }
    });
    req.on("error", reject);
  });
}

async function serveStatic(res: ServerResponse, urlPath: string): Promise<void> {
  const requested = urlPath === "/" ? "/index.html" : urlPath;
  const roots = [CLIENT_DIR, PUBLIC_DIR];
  for (const root of roots) {
    const candidate = normalize(join(root, requested));
    if (!candidate.startsWith(root)) {
      res.writeHead(403).end("forbidden");
      return;
    }
    if (!existsSync(candidate)) continue;
    const content = await readFile(candidate);
    res.writeHead(200, { "Content-Type": MIME[extname(candidate)] || "application/octet-stream" });
    res.end(content);
    return;
  }
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("not found");
}

// ---- API handlers ----------------------------------------------------------

function makeApiHandler(registry: ExperimentRegistry) {
  return async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const method = req.method || "GET";
    const parts = url.pathname.split("/").filter(Boolean); // e.g. ["api","experiments","id","snapshot"]

    if (parts[0] !== "api") {
      res.writeHead(404).end("not found");
      return;
    }

    // GET /api/config-schema
    if (method === "GET" && parts.length === 2 && parts[1] === "config-schema") {
      return sendJson(res, 200, { schema: CONFIG_SCHEMA });
    }

    if (parts[1] !== "experiments") {
      return sendJson(res, 404, { error: "unknown api route" });
    }

    // GET /api/experiments
    if (method === "GET" && parts.length === 2) {
      return sendJson(res, 200, { experiments: registry.list().map((e) => e.info()) });
    }

    // POST /api/experiments
    if (method === "POST" && parts.length === 2) {
      const body = await readBody(req);
      try {
        const { experiment } = registry.create(body.name as string, body.config);
        return sendJson(res, 201, { experiment: experiment.info() });
      } catch (err) {
        return sendJson(res, 400, { error: (err as Error).message });
      }
    }

    if (parts.length < 3) return sendJson(res, 404, { error: "missing experiment id" });
    const exp = registry.get(parts[2]!);
    if (!exp) return sendJson(res, 404, { error: "experiment not found" });

    const sub = parts.slice(3);

    // DELETE /api/experiments/:id
    if (method === "DELETE" && sub.length === 0) {
      registry.remove(exp.id);
      return sendJson(res, 200, { ok: true });
    }

    // GET /api/experiments/:id
    if (method === "GET" && sub.length === 0) {
      return sendJson(res, 200, { experiment: exp.info() });
    }

    // POST /api/experiments/:id/:action
    if (method === "POST" && sub.length === 1) {
      switch (sub[0]) {
        case "start": exp.start(); break;
        case "pause": exp.pause(); break;
        case "stop": exp.stop(); break;
        case "restart": exp.restart(); break;
        case "step": {
          const body = await readBody(req);
          exp.step(typeof body.ticks === "number" ? body.ticks : 24);
          return sendJson(res, 200, { snapshot: exp.latest, experiment: exp.info() });
        }
        case "speed": {
          const body = await readBody(req);
          exp.setSpeed(typeof body.speed === "number" ? body.speed : 10);
          return sendJson(res, 200, { experiment: exp.info() });
        }
        case "config": {
          const body = await readBody(req);
          const result = exp.applyOverrides((body.overrides || body.config || {}) as Record<string, unknown>);
          return sendJson(res, result.errors.length ? 400 : 200, { ...result, experiment: exp.info() });
        }
        case "run-until": {
          const body = await readBody(req);
          const spec = body.spec as { operator?: string; conditions?: unknown[] } | null | undefined;
          if (spec && (spec.operator !== "and" && spec.operator !== "or" || !Array.isArray(spec.conditions))) {
            return sendJson(res, 400, { error: "invalid run-until spec" });
          }
          exp.setRunUntil(spec as never);
          return sendJson(res, 200, { experiment: exp.info() });
        }
        default:
          return sendJson(res, 404, { error: `unknown action ${sub[0]}` });
      }
      return sendJson(res, 200, { experiment: exp.info() });
    }

    // GET sub-resources
    if (method === "GET" && sub.length >= 1) {
      switch (sub[0]) {
        case "snapshot": {
          const afterEvent = Number(url.searchParams.get("afterEvent") ?? -1);
          const afterFoodSeq = Number(url.searchParams.get("afterFoodSeq") ?? 0);
          const afterResourceSeq = Number(url.searchParams.get("afterResourceSeq") ?? 0);
          return sendJson(res, 200, {
            snapshot: exp.latest,
            events: exp.eventsSince(afterEvent),
            food: exp.foodSince(afterFoodSeq),
            resources: exp.resourceSince(afterResourceSeq),
            experiment: exp.info(),
          });
        }
        case "agent": {
          const detail = exp.agentDetail(Number(sub[1] ?? NaN));
          return detail ? sendJson(res, 200, { agent: detail }) : sendJson(res, 404, { error: "agent not found" });
        }
        case "results":
          return sendJson(res, 200, { result: exp.results(), timeline: exp.timeline() });
        case "metrics":
          return sendJson(res, 200, { metrics: exp.metrics(), experiment: exp.info() });
        case "config":
          return sendJson(res, 200, { config: exp.config });
        case "world":
          return sendJson(res, 200, { world: exp.terrain(), weatherRegionSize: exp.config.weatherRegionSize });
        // ---- Phase 7-10 reads ---------------------------------------------------
        case "civilizations":
          return sendJson(res, 200, { civilizations: exp.civilizations() });
        case "polities":
          return sendJson(res, 200, { polities: exp.polities() });
        case "wars":
          return sendJson(res, 200, { wars: exp.wars() });
        case "cultures":
          return sendJson(res, 200, { cultures: exp.cultures() });
        case "beliefs":
          return sendJson(res, 200, { beliefs: exp.beliefs() });
        case "currencies":
          return sendJson(res, 200, { currencies: exp.currencies() });
        case "schools":
          return sendJson(res, 200, { schools: exp.schools() });
        case "dynasties":
          return sendJson(res, 200, { dynasties: exp.dynasties() });
        case "figures":
          return sendJson(res, 200, { figures: exp.figures() });
        case "history":
          return sendJson(res, 200, { history: exp.historyTimeline() });
        case "snapshots":
          return sendJson(res, 200, { snapshots: exp.snapshots() });
        case "analytics":
          return sendJson(res, 200, { analytics: exp.analytics() });
        case "archive":
          return sendJson(res, 200, { archive: exp.archive() });
        case "event-chain": {
          const eventId = Number(sub[1] ?? NaN);
          if (!Number.isFinite(eventId)) return sendJson(res, 400, { error: "eventId required" });
          return sendJson(res, 200, { chain: exp.eventChain(eventId) });
        }
        case "compare": {
          const other = registry.get(sub[1] ?? "");
          if (!other) return sendJson(res, 404, { error: "comparison experiment not found" });
          return sendJson(res, 200, { comparison: exp.compareWith(other) });
        }
        default:
          return sendJson(res, 404, { error: `unknown resource ${sub[0]}` });
      }
    }

    return sendJson(res, 404, { error: "not found" });
  };
}

// ---- server factory ---------------------------------------------------------

export interface WorldServer {
  server: Server;
  registry: ExperimentRegistry;
  port: number;
  start: () => Promise<number>;
  stop: () => Promise<void>;
}

export function createWorldServer(options: { port?: number } = {}): WorldServer {
  const registry = new ExperimentRegistry();
  const handleApi = makeApiHandler(registry);

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    try {
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url);
        return;
      }
      await serveStatic(res, url.pathname);
    } catch (err) {
      if (!res.headersSent) sendJson(res, 500, { error: (err as Error).message });
    }
  });

  // Pump: every 100ms each running experiment advances by its speed (ticks).
  const timer = setInterval(() => {
    for (const exp of registry.list()) {
      if (exp.status === "running") exp.advance(exp.speed);
    }
  }, 100);
  timer.unref?.();

  let port = options.port ?? 0;
  return {
    server,
    registry,
    get port() {
      return port;
    },
    start: () =>
      new Promise((resolve) => {
        server.listen(port, "127.0.0.1", () => {
          const address = server.address();
          port = typeof address === "object" && address ? address.port : port;
          resolve(port);
        });
      }),
    stop: () =>
      new Promise((resolve) => {
        clearInterval(timer);
        server.close(() => resolve());
      }),
  };
}

// ---- CLI entry -------------------------------------------------------------

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const port = Number(process.env.PORT || 8099);
  const app = createWorldServer({ port });
  app.start().then((actual) => {
    console.log(`[world] artificial world server listening on http://localhost:${actual}`);
    console.log(`[world] open the Lab at http://localhost:${actual}/`);
    console.log(`[world] CLI mode: npm run cli`);
  });
}
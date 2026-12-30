import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { buildInspectorCatalog, getHistoricalBenchmarks } from "./inspector.mjs";
import { runCBinary } from "./c_backend.mjs";
import { sendJson, readJsonBody } from "./http_utils.mjs";
import {
  BUNDLED_FIXTURES,
  C_TIMEOUT_MS,
  DIST_DIR,
  HOST,
  MIME_TYPES,
  PORT,
  ROOT_DIR,
  STUDIO_API_BIN
} from "./config.mjs";

const inspectorItems = buildInspectorCatalog(ROOT_DIR);

const API_ACTIONS = {
  "/api/dataset/validate": "validate",
  "/api/dataset/generate": "generate",
  "/api/pbwt/trace": "pbwt_trace",
  "/api/matches": "matches",
  "/api/top-k": "top_k",
  "/api/nearest": "nearest",
  "/api/tree": "tree",
  "/api/benchmark": "benchmark"
};

async function handleFixtureList(res) {
  const fixtures = BUNDLED_FIXTURES.map(({ id, name, category, defaultL, description, relPath }) => ({
    id,
    name,
    category,
    defaultL,
    description,
    relPath
  }));
  return sendJson(res, 200, { ok: true, fixtures });
}

async function handleFixtureLoad(res, id) {
  const fixture = BUNDLED_FIXTURES.find((item) => item.id === id);
  if (!fixture) {
    return sendJson(res, 404, { ok: false, error: "Bundled fixture not found." });
  }

  const panelPath = path.join(ROOT_DIR, fixture.relPath);
  if (!fs.existsSync(panelPath)) {
    return sendJson(res, 404, { ok: false, error: "Fixture file missing on disk." });
  }

  const panelText = fs.readFileSync(panelPath, "utf8");
  const validation = await runCBinary(
    { action: "validate", panelText },
    undefined,
    STUDIO_API_BIN,
    ROOT_DIR,
    C_TIMEOUT_MS
  );
  if (!validation.ok) return sendJson(res, 400, validation);

  const variantsTsv = readOptionalText(fixture.variantsPath);
  const variantMapText = readOptionalText(fixture.variantMapPath);
  const labelsTsv = readOptionalText(fixture.labelsPath);
  return sendJson(res, 200, {
    ...validation,
    id: fixture.id,
    name: fixture.name,
    category: fixture.category,
    defaultL: fixture.defaultL,
    description: fixture.description,
    relPath: fixture.relPath,
    variantsTsv,
    variantMapText,
    labelsTsv,
    panelText
  });
}

function readOptionalText(relativePath) {
  if (!relativePath) return undefined;
  const fullPath = path.join(ROOT_DIR, relativePath);
  return fs.existsSync(fullPath) ? fs.readFileSync(fullPath, "utf8") : undefined;
}

async function handlePostAction(req, res, action) {
  const body = await readJsonBody(req);
  const abortController = new AbortController();
  req.on("close", () => {
    if (!res.writableEnded) abortController.abort();
  });

  const result = await runCBinary(
    { ...body, action },
    abortController.signal,
    STUDIO_API_BIN,
    ROOT_DIR,
    C_TIMEOUT_MS
  );
  return sendJson(res, result.ok ? 200 : 400, result);
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  if (req.method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      cBackendReady: fs.existsSync(STUDIO_API_BIN),
      binaryPath: path.relative(ROOT_DIR, STUDIO_API_BIN),
      frontendDistReady: fs.existsSync(path.join(DIST_DIR, "index.html"))
    });
  }

  if (req.method === "GET" && pathname === "/api/inspector") {
    return sendJson(res, 200, { ok: true, items: inspectorItems });
  }
  if (req.method === "GET" && pathname === "/api/historical-benchmarks") {
    return sendJson(res, 200, { ok: true, ...getHistoricalBenchmarks() });
  }
  if (req.method === "GET" && pathname === "/api/fixtures") {
    return handleFixtureList(res);
  }
  if (req.method === "GET" && pathname.startsWith("/api/fixtures/")) {
    const id = decodeURIComponent(pathname.slice("/api/fixtures/".length));
    return handleFixtureLoad(res, id);
  }

  const action = API_ACTIONS[pathname];
  if (req.method === "POST" && action) {
    return handlePostAction(req, res, action);
  }
  return sendJson(res, 404, { ok: false, error: "API route not found." });
}

function serveStatic(res, url) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    return res.end("PBWT Studio API server is running. Build the frontend or start the Vite dev server.");
  }

  let requestPath = decodeURIComponent(url.pathname);
  if (requestPath === "/") requestPath = "/index.html";
  const safePath = path.normalize(requestPath).replace(/^(\.\.(\/|\\|$))+/, "");
  let target = path.join(DIST_DIR, safePath);
  if (!target.startsWith(DIST_DIR) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(DIST_DIR, "index.html");
  }

  const extension = path.extname(target).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[extension] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    if (url.pathname.startsWith("/api/")) await handleApi(req, res, url);
    else serveStatic(res, url);
  } catch (error) {
    if (!res.headersSent) {
      const message = error instanceof Error ? error.message : "Server error";
      sendJson(res, 500, { ok: false, error: message });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`PBWT Studio backend listening on http://${HOST}:${PORT}`);
});

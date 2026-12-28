import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4173);
const MAX_BODY_BYTES = 16 * 1024 * 1024;
const C_TIMEOUT_MS = 60000;

const IS_WIN = process.platform === "win32";
const STUDIO_API_BIN = path.join(
  ROOT_DIR,
  "build",
  IS_WIN ? "pbwt-studio-api.exe" : "pbwt-studio-api"
);
const DIST_DIR = path.join(ROOT_DIR, "frontend", "dist");

const BUNDLED_FIXTURES = [
  {
    id: "small-3x5",
    name: "Small Sample Panel (3 × 5)",
    category: "Sample",
    relPath: "tests/fixtures/panel.txt",
    defaultL: 2,
    description: "Primary worked example from Durbin (2014) and project specification."
  },
  {
    id: "moderate-64x512",
    name: "Moderate Panel (64 × 512)",
    category: "Sample",
    relPath: "tests/fixtures/panel-64x512.txt",
    defaultL: 16,
    description: "64 haplotypes × 512 markers; produces 3,150 maximal matches at L = 16."
  },
  {
    id: "all-zero",
    name: "All Zeroes (Identical 0s)",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/all-zero.txt",
    defaultL: 2,
    description: "All haplotypes have 0 at every marker; tests complete pairwise matching."
  },
  {
    id: "all-one",
    name: "All Ones (Identical 1s)",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/all-one.txt",
    defaultL: 2,
    description: "All haplotypes have 1 at every marker; tests maximal boundary runs."
  },
  {
    id: "complements",
    name: "Complementary Rows",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/complements.txt",
    defaultL: 1,
    description: "Exact bitwise complements; zero matches at any threshold."
  },
  {
    id: "duplicate-rows",
    name: "Duplicate Rows",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/duplicate-rows.txt",
    defaultL: 2,
    description: "Contains identical rows alongside non-matching haplotypes."
  },
  {
    id: "multiple-blocks",
    name: "Multiple Matching Blocks",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/multiple-blocks.txt",
    defaultL: 2,
    description: "Separate exact runs separated by mismatches for the same pairs."
  },
  {
    id: "range-max",
    name: "Non-Adjacent PBWT Range Max",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/range-max.txt",
    defaultL: 2,
    description: "Tests divergence range-maximum across non-adjacent PBWT ranks."
  },
  {
    id: "alternating-runs",
    name: "Alternating Match Runs",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/alternating-runs.txt",
    defaultL: 2,
    description: "Alternating shared intervals closing at interior boundaries."
  },
  {
    id: "first-last-mismatch",
    name: "First & Last Marker Mismatches",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/first-last-mismatch.txt",
    defaultL: 2,
    description: "Runs bounded strictly inside the first and final columns."
  },
  {
    id: "threshold-boundaries",
    name: "Match Length Thresholds",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/threshold-boundaries.txt",
    defaultL: 2,
    description: "Runs near L - 1, L, and L + 1 length boundaries."
  },
  {
    id: "monomorphic-columns",
    name: "Monomorphic Columns",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/monomorphic-columns.txt",
    defaultL: 2,
    description: "Columns where all haplotypes share the same allele."
  },
  {
    id: "word-boundary",
    name: "64-Marker Match Boundary",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/word-boundary.txt",
    defaultL: 64,
    description: "Tests long runs spanning 64-marker word boundaries."
  },
  {
    id: "single-haplotype",
    name: "Single Haplotype (M = 1)",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/single-haplotype.txt",
    defaultL: 1,
    description: "Degenerate single-row panel with zero possible pairs."
  },
  {
    id: "single-marker",
    name: "Single Marker (N = 1)",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/single-marker.txt",
    defaultL: 1,
    description: "Single-column panel testing minimal marker boundary."
  },
  {
    id: "single-cell",
    name: "Single Cell (1 × 1)",
    category: "Edge Case",
    relPath: "tests/fixtures/edge/single-cell.txt",
    defaultL: 1,
    description: "Minimal 1 × 1 panel."
  }
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

function sendJson(res, statusCode, data) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error("Request payload exceeded 16 MB limit."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8");
        resolve(raw.length > 0 ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("Invalid JSON request body."));
      }
    });
    req.on("error", (err) => reject(err));
  });
}

function runCBinary(payload, abortSignal) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(STUDIO_API_BIN)) {
      reject(
        new Error(
          `Compiled C backend not found at ${STUDIO_API_BIN}. Run launch script or compile pbwt-studio-api.`
        )
      );
      return;
    }

    const child = spawn(STUDIO_API_BIN, [], {
      cwd: ROOT_DIR,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"]
    });

    const outChunks = [];
    const errChunks = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        reject(new Error("C backend execution timed out."));
      }
    }, C_TIMEOUT_MS);

    const onAbort = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        child.kill();
        reject(new Error("Request aborted by client."));
      }
    };
    if (abortSignal) {
      abortSignal.addEventListener("abort", onAbort, { once: true });
    }

    child.stdout.on("data", (d) => outChunks.push(d));
    child.stderr.on("data", (d) => errChunks.push(d));

    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        if (abortSignal) abortSignal.removeEventListener("abort", onAbort);
        reject(err);
      }
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (abortSignal) abortSignal.removeEventListener("abort", onAbort);

      const stdoutText = Buffer.concat(outChunks).toString("utf8").trim();
      const stderrText = Buffer.concat(errChunks).toString("utf8").trim();

      if (code !== 0 && !stdoutText) {
        reject(new Error(stderrText || `C backend exited with status ${code}.`));
        return;
      }

      try {
        resolve(JSON.parse(stdoutText));
      } catch {
        reject(
          new Error(
            `Malformed JSON from C backend: ${stdoutText.slice(0, 200)} ${stderrText}`
          )
        );
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

function extractCStructSnippet(relFile, markerRegex) {
  const fullPath = path.join(ROOT_DIR, relFile);
  if (!fs.existsSync(fullPath)) return null;
  const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
  const startIdx = lines.findIndex((line) => markerRegex.test(line));
  if (startIdx === -1) return null;

  let endIdx = startIdx;
  let depth = 0;
  let sawBrace = false;
  for (let i = startIdx; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === "{") {
        depth++;
        sawBrace = true;
      } else if (ch === "}") {
        depth--;
      }
    }
    endIdx = i;
    if (sawBrace && depth <= 0 && lines[i].includes(";")) {
      break;
    }
    if (!sawBrace && lines[i].includes(";") && i > startIdx) {
      break;
    }
  }

  return {
    file: relFile,
    startLine: startIdx + 1,
    endLine: endIdx + 1,
    declaration: lines.slice(startIdx, endIdx + 1).join("\n")
  };
}

function buildInspectorCatalog() {
  const specs = [
    {
      name: "HaplotypePanel",
      file: "include/panel.h",
      regex: /typedef struct \{[\s\S]*|^\s*size_t row_count;/,
      anchor: /row_count;/,
      memory: "Contiguous 1D uint8_t buffer of length M × N in column-major order: alleles[site * row_count + row].",
      purpose: "Stores aligned binary haplotypes so each marker column forms a contiguous slice for cache-friendly PBWT sweeps."
    },
    {
      name: "PbwtColumn",
      file: "src/pbwt_internal.h",
      anchor: /size_t \*order;/,
      memory: "Two pairs of size_t arrays (4 × M × sizeof(size_t) total) swapped between current and next markers.",
      purpose: "Maintains PBWT rank-to-row permutation (order[i]) and longest common suffix start (divergence[i]) in O(M) space."
    },
    {
      name: "PbwtMatch",
      file: "include/pbwt.h",
      anchor: /size_t row_a;/,
      memory: "Stack-allocated 4-field struct (row_a, row_b, start, end) passed by pointer during PbwtMatchSink callbacks.",
      purpose: "Represents one maximal exact run [start, end) between row_a < row_b without storing all matches in memory."
    },
    {
      name: "MatchHeap",
      file: "src/top_k.c",
      anchor: /PbwtMatch \*matches;/,
      memory: "Contiguous dynamic array growing up to capacity K (O(K) extra space), forming an implicit binary min-heap.",
      purpose: "Retains the K longest matches (with weakest retained match at index 0 for O(log K) replacement checks)."
    },
    {
      name: "Distances",
      file: "src/tree.c",
      anchor: /double \*values;/,
      memory: "Flat M × M double matrix (values[a * rows + b]) plus longest match lengths per pair.",
      purpose: "Stores pairwise normalized distances d = 1 - longest_run / window_length updated during average-linkage merges."
    },
    {
      name: "TreeNode",
      file: "include/tree.h",
      anchor: /size_t left;/,
      memory: "Flat array of 2M - 1 TreeNode structs (0..M-1 leaves, M..2M-2 internal merge nodes).",
      purpose: "Represents the hierarchical similarity dendrogram as an array-indexed binary tree (not a BST)."
    },
    {
      name: "NearestMatch",
      file: "src/main.c",
      anchor: /PbwtMatch best;/,
      memory: "Single scalar row index plus one PbwtMatch struct tracked in O(1) extra space during callback streaming.",
      purpose: "Finds the longest qualifying match for a target haplotype via callback-based best-record replacement."
    },
    {
      name: "MatchList",
      file: "bench/benchmark.c",
      anchor: /size_t capacity;/,
      memory: "Doubling growable array of PbwtMatch records used strictly by correctness verification mode.",
      purpose: "Collects emitted records from PBWT and brute-force matchers for qsort and record-by-record verification."
    }
  ];

  const items = {};
  for (const spec of specs) {
    const fullPath = path.join(ROOT_DIR, spec.file);
    let snippet = null;
    if (fs.existsSync(fullPath)) {
      const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
      const anchorIdx = lines.findIndex((l) => spec.anchor.test(l));
      if (anchorIdx !== -1) {
        let startIdx = anchorIdx;
        while (startIdx > 0 && !lines[startIdx].includes("typedef struct")) {
          startIdx--;
        }
        snippet = extractCStructSnippet(spec.file, new RegExp(lines[startIdx].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      }
    }
    items[spec.name] = {
      name: spec.name,
      file: snippet ? snippet.file : spec.file,
      startLine: snippet ? snippet.startLine : null,
      endLine: snippet ? snippet.endLine : null,
      declaration: snippet ? snippet.declaration : "// Source declaration unavailable",
      memory: spec.memory,
      purpose: spec.purpose
    };
  }
  return items;
}

function getHistoricalBenchmarks() {
  return {
    sourceFile: "report/benchmark.txt",
    environment: "Fedora Linux x86-64, Intel Core i7-12650H, GCC 16.2.1 (-O3 -g -std=c11)",
    note: "Historical measurements recorded in report/benchmark.txt. Single runs per configuration; 50,000-row run verified match count agreement.",
    rows: [
      {
        rows: 500,
        sites: 64,
        minLength: 64,
        matches: 1111,
        pbwtSeconds: 0.000389882,
        bruteSeconds: 0.003296214,
        speedup: 8.5,
        peakKibPbwt: 1860,
        peakKibBrute: 1900,
        verification: "Exact sorted records verified"
      },
      {
        rows: 5000,
        sites: 64,
        minLength: 64,
        matches: 118459,
        pbwtSeconds: 0.003950633,
        bruteSeconds: 0.386500825,
        speedup: 97.8,
        peakKibPbwt: 2244,
        peakKibBrute: 2116,
        verification: "Exact sorted records verified"
      },
      {
        rows: 50000,
        sites: 64,
        minLength: 64,
        matches: 11907916,
        pbwtSeconds: 0.072111126,
        bruteSeconds: 39.299525232,
        speedup: 545.0,
        peakKibPbwt: 6336,
        peakKibBrute: 4864,
        verification: "Match count verified (11,907,916)"
      }
    ]
  };
}

const INSPECTOR_CACHE = buildInspectorCatalog();

async function handleApi(req, res, urlObj) {
  const pathname = urlObj.pathname;

  if (req.method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, {
      ok: true,
      cBackendReady: fs.existsSync(STUDIO_API_BIN),
      binaryPath: path.relative(ROOT_DIR, STUDIO_API_BIN),
      frontendDistReady: fs.existsSync(path.join(DIST_DIR, "index.html"))
    });
  }

  if (req.method === "GET" && pathname === "/api/inspector") {
    return sendJson(res, 200, { ok: true, items: INSPECTOR_CACHE });
  }

  if (req.method === "GET" && pathname === "/api/historical-benchmarks") {
    return sendJson(res, 200, { ok: true, ...getHistoricalBenchmarks() });
  }

  if (req.method === "GET" && pathname === "/api/fixtures") {
    return sendJson(res, 200, {
      ok: true,
      fixtures: BUNDLED_FIXTURES.map(({ id, name, category, defaultL, description, relPath }) => ({
        id,
        name,
        category,
        defaultL,
        description,
        relPath
      }))
    });
  }

  if (req.method === "GET" && pathname.startsWith("/api/fixtures/")) {
    const id = decodeURIComponent(pathname.slice("/api/fixtures/".length));
    const entry = BUNDLED_FIXTURES.find((f) => f.id === id);
    if (!entry) {
      return sendJson(res, 404, { ok: false, error: "Bundled fixture not found." });
    }
    const fullPath = path.join(ROOT_DIR, entry.relPath);
    if (!fs.existsSync(fullPath)) {
      return sendJson(res, 404, { ok: false, error: "Fixture file missing on disk." });
    }
    const rawText = fs.readFileSync(fullPath, "utf8");
    const validated = await runCBinary({ action: "validate", panelText: rawText });
    if (!validated.ok) {
      return sendJson(res, 400, validated);
    }
    return sendJson(res, 200, {
      ...validated,
      id: entry.id,
      name: entry.name,
      category: entry.category,
      defaultL: entry.defaultL,
      description: entry.description,
      relPath: entry.relPath,
      panelText: rawText
    });
  }

  const actionMap = {
    "/api/dataset/validate": "validate",
    "/api/dataset/generate": "generate",
    "/api/pbwt/trace": "pbwt_trace",
    "/api/matches": "matches",
    "/api/top-k": "top_k",
    "/api/nearest": "nearest",
    "/api/tree": "tree",
    "/api/benchmark": "benchmark"
  };

  if (req.method === "POST" && actionMap[pathname]) {
    const body = await readJsonBody(req);
    const ac = new AbortController();
    req.on("close", () => {
      if (!res.writableEnded) ac.abort();
    });
    const result = await runCBinary({ ...body, action: actionMap[pathname] }, ac.signal);
    return sendJson(res, result.ok ? 200 : 400, result);
  }

  return sendJson(res, 404, { ok: false, error: "API route not found." });
}

function serveStatic(req, res, urlObj) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(
      "PBWT Studio API server is running. Build frontend (npm --prefix frontend run build) or run Vite dev server (npm --prefix frontend run dev)."
    );
    return;
  }

  let reqPath = decodeURIComponent(urlObj.pathname);
  if (reqPath === "/") reqPath = "/index.html";
  const safePath = path.normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, "");
  let target = path.join(DIST_DIR, safePath);

  if (!target.startsWith(DIST_DIR) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(DIST_DIR, "index.html");
  }

  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || "/", `http://${HOST}:${PORT}`);
    if (urlObj.pathname.startsWith("/api/")) {
      await handleApi(req, res, urlObj);
    } else {
      serveStatic(req, res, urlObj);
    }
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : "Server error" });
    }
  }
});

server.listen(PORT, HOST, () => {
  console.log(`PBWT Studio backend listening on http://${HOST}:${PORT}`);
});

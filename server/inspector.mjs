import fs from "node:fs";
import path from "node:path";

function extractCStructSnippet(rootDir, relFile, markerRegex) {
  const fullPath = path.join(rootDir, relFile);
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
export function buildInspectorCatalog(rootDir) {
  const specs = [
    {
      name: "HaplotypePanel",
      file: "c/core/panel.h",
      regex: /typedef struct \{[\s\S]*|^\s*size_t row_count;/,
      anchor: /row_count;/,
      memory: "Contiguous 1D uint8_t buffer of length M × N in column-major order: alleles[site * row_count + row].",
      purpose: "Stores aligned binary haplotypes so each marker column forms a contiguous slice for cache-friendly PBWT sweeps."
    },
    {
      name: "PbwtColumn",
      file: "c/core/matching.h",
      anchor: /size_t \*order;/,
      memory: "Two pairs of size_t arrays (4 × M × sizeof(size_t) total) swapped between current and next markers.",
      purpose: "Maintains PBWT rank-to-row permutation (order[i]) and longest common suffix start (divergence[i]) in O(M) space."
    },
    {
      name: "PbwtMatch",
      file: "c/core/matching.h",
      anchor: /size_t row_a;/,
      memory: "Stack-allocated 4-field struct (row_a, row_b, start, end) passed by pointer during PbwtMatchSink callbacks.",
      purpose: "Represents one maximal exact run [start, end) between row_a < row_b without storing all matches in memory."
    },
    {
      name: "MatchHeap",
      file: "c/core/top_k.c",
      anchor: /PbwtMatch \*matches;/,
      memory: "Contiguous dynamic array growing up to capacity K (O(K) extra space), forming an implicit binary min-heap.",
      purpose: "Retains the K longest matches (with weakest retained match at index 0 for O(log K) replacement checks)."
    },
    {
      name: "Distances",
      file: "c/core/tree.c",
      anchor: /double \*values;/,
      memory: "Flat M × M double matrix (values[a * rows + b]) plus longest match lengths per pair.",
      purpose: "Stores pairwise normalized distances d = 1 - longest_run / window_length updated during average-linkage merges."
    },
    {
      name: "TreeNode",
      file: "c/core/tree.h",
      anchor: /size_t left;/,
      memory: "Flat array of 2M - 1 TreeNode structs (0..M-1 leaves, M..2M-2 internal merge nodes).",
      purpose: "Represents the hierarchical similarity dendrogram as an array-indexed binary tree (not a BST)."
    },
    {
      name: "SimilarityGraph",
      file: "c/core/tree.h",
      anchor: /size_t \*offsets;/,
      memory: "CSR adjacency list: offsets[0..rows] indexes the flat neighbor array; an undirected edge appears in both rows.",
      purpose: "Exposes threshold-connected haplotypes as a graph alongside the average-linkage dendrogram."
    },
    {
      name: "RowHashSlot",
      file: "c/core/tree.c",
      anchor: /uint64_t hash;/,
      memory: "Open-addressed hash table slot storing a sequence hash and representative row index.",
      purpose: "Groups identical haplotype rows and verifies equal hashes against alleles to resolve collisions."
    },
    {
      name: "NearestMatch",
      file: "c/cli/pbwt_cli.c",
      anchor: /PbwtMatch best;/,
      memory: "Single scalar row index plus one PbwtMatch struct tracked in O(1) extra space during callback streaming.",
      purpose: "Finds the longest qualifying match for a target haplotype via callback-based best-record replacement."
    },
    {
      name: "MatchList",
      file: "c/cli/benchmark.c",
      anchor: /size_t capacity;/,
      memory: "Doubling growable array of PbwtMatch records used strictly by correctness verification mode.",
      purpose: "Collects emitted records from PBWT and brute-force matchers for qsort and record-by-record verification."
    }
  ];

  const items = {};
  for (const spec of specs) {
    const fullPath = path.join(rootDir, spec.file);
    let snippet = null;
    if (fs.existsSync(fullPath)) {
      const lines = fs.readFileSync(fullPath, "utf8").split(/\r?\n/);
      const anchorIdx = lines.findIndex((l) => spec.anchor.test(l));
      if (anchorIdx !== -1) {
        let startIdx = anchorIdx;
        while (startIdx > 0 && !lines[startIdx].includes("typedef struct")) {
          startIdx--;
        }
        snippet = extractCStructSnippet(rootDir, spec.file, new RegExp(lines[startIdx].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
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

export function getHistoricalBenchmarks() {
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

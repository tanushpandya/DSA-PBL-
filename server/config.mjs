import path from "node:path";
import { fileURLToPath } from "node:url";
const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, "..");
export const HOST = process.env.HOST || "127.0.0.1";
export const PORT = Number(process.env.PORT || 4173);
export const MAX_BODY_BYTES = 16 * 1024 * 1024;
export const C_TIMEOUT_MS = 60000;
export const STUDIO_API_BIN = path.join(ROOT_DIR, "build", process.platform === "win32" ? "pbwt-studio-api.exe" : "pbwt-studio-api");
export const DIST_DIR = path.join(ROOT_DIR, "frontend", "dist");
export const BUNDLED_FIXTURES = [
  {
    id: "1000g-chr20-64x8192",
    name: "1000 Genomes chr20 · 64 haplotypes × 8,192 SNPs",
    category: "Real phased data",
    relPath: "data/1000genomes-chr20-64x8192.txt",
    variantsPath: "data/1000genomes-chr20-64x8192.txt.variants.tsv",
    variantMapPath: "data/1000genomes-chr20-64x8192.txt.alleles.map",
    labelsPath: "data/1000genomes-chr20-64x8192.haplotypes.tsv",
    defaultL: 12,
    description: "A 64-haplotype, 8,192-marker real-data slice from 32 1000 Genomes Phase 3 samples balanced across EUR, EAS, AFR, and AMR populations."
  },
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
    id: "1000g-chr20-full",
    name: "1000 Genomes Phase 3 · full chr20 (8 haplotypes)",
    category: "Real phased data",
    relPath: "data/1000genomes-chr20-full.txt",
    variantMapPath: "data/1000genomes-chr20-full.txt.alleles.map",
    labelsPath: "data/1000genomes-chr20-full.haplotypes.tsv",
    defaultL: 12,
    description: "All eligible biallelic SNPs on chromosome 20 from four Phase 3 samples, with both phased haplotypes per sample."
  },
  {
    id: "1000g-chr20-sample",
    name: "1000 Genomes Phase 3 · chr20 (8 haplotypes × 512 SNPs)",
    category: "Real phased data",
    relPath: "data/1000genomes-chr20-sample.txt",
    variantsPath: "data/1000genomes-chr20-sample.txt.variants.tsv",
    labelsPath: "data/1000genomes-chr20-sample.haplotypes.tsv",
    defaultL: 12,
    description: "First 512 biallelic phased SNPs streamed from the public 1000 Genomes Phase 3 chromosome 20 VCF; four samples, two haplotypes each."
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


export const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

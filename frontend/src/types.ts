export type NavPageId =
  | "overview"
  | "dataset"
  | "pbwt"
  | "matches"
  | "top-k"
  | "nearest"
  | "tree"
  | "benchmarks";

export interface ActiveDataset {
  id: string;
  name: string;
  sourceType: "fixture" | "manual" | "upload" | "synthetic";
  description: string;
  panelText: string;
  rowCount: number;
  siteCount: number;
  allelesIncluded: boolean;
  alleles: number[];
  rowsPreview: string[];
  revision: number;
}

export interface FixtureSummary {
  id: string;
  name: string;
  category: string;
  defaultL: number;
  description: string;
  relPath: string;
}

export interface FixtureLoadedResponse {
  ok: boolean;
  error?: string;
  id: string;
  name: string;
  category: string;
  defaultL: number;
  description: string;
  relPath: string;
  panelText: string;
  rowCount: number;
  siteCount: number;
  totalCells: number;
  allelesIncluded: boolean;
  alleles?: number[];
}

export interface ValidateResponse {
  ok: boolean;
  error?: string;
  rowCount: number;
  siteCount: number;
  totalCells: number;
  allelesIncluded: boolean;
  alleles?: number[];
}

export interface GenerateResponse {
  ok: boolean;
  error?: string;
  rowCount: number;
  siteCount: number;
  seed: number;
  ancestors: number;
  mutationPercent: number;
  allelesIncluded: boolean;
  panelTextIncluded: boolean;
  alleles?: number[];
  panelText?: string;
}

export interface PbwtStepEvent {
  rank: number;
  row: number;
  oldDivergence: number;
  allele: number;
  targetRank: number;
  newDivergence: number;
  runningP: number;
  runningQ: number;
}

export interface PbwtTraceFrame {
  site: number;
  prefixEnd: number;
  columnAlleles: number[];
  orderBefore: number[];
  divBefore: number[];
  zeroPartition: number[];
  onePartition: number[];
  orderAfter: number[];
  divAfter: number[];
  events: PbwtStepEvent[];
}

export interface PbwtTraceResponse {
  ok: boolean;
  error?: string;
  rowCount: number;
  siteCount: number;
  windowStart: number;
  windowEnd: number;
  sizeOfSizeT: number;
  bufferCount: number;
  bytesPerArray: number;
  totalAuxiliaryBytes: number;
  initialOrder: number[];
  initialDivergence: number[];
  frames: PbwtTraceFrame[];
  finalOrder: number[];
  finalDivergence: number[];
}

export interface PbwtMatch {
  rowA: number;
  rowB: number;
  start: number;
  end: number;
  length: number;
}

export interface MatchesResponse {
  ok: boolean;
  error?: string;
  algorithm: "pbwt" | "brute";
  minLength: number;
  rowCount: number;
  siteCount: number;
  totalUnfiltered: number;
  totalFiltered: number;
  offset: number;
  limit: number;
  truncated: boolean;
  elapsedMs: number;
  comparisons: number;
  matches: PbwtMatch[];
  streamSample: PbwtMatch[];
}

export type HeapEventType =
  | "INCOMING"
  | "INSERT"
  | "SIFT_UP_SWAP"
  | "ROOT_COMPARE"
  | "ROOT_REPLACE"
  | "SIFT_DOWN_SWAP"
  | "REJECT"
  | "FINAL_POP";

export interface HeapTraceEvent {
  seq: number;
  type: HeapEventType;
  indexA: number;
  indexB: number;
  count: number;
  capacity: number;
  limit: number;
  incoming: PbwtMatch;
  snapshot: PbwtMatch[];
}

export interface TopKResponse {
  ok: boolean;
  error?: string;
  minLength: number;
  k: number;
  totalStreamedMatches: number;
  eventsCountTotal: number;
  eventsTruncated: boolean;
  results: PbwtMatch[];
  events: HeapTraceEvent[];
}

export interface NearestTraceEvent {
  seq: number;
  isNewBest: boolean;
  reason: string;
  match: PbwtMatch;
}

export interface NearestResponse {
  ok: boolean;
  error?: string;
  row: number;
  minLength: number;
  totalQualifyingForRow: number;
  hasBestMatch: boolean;
  eventsTruncated: boolean;
  bestMatch: PbwtMatch | null;
  partnerRow: number | null;
  events: NearestTraceEvent[];
}

export interface TreeNode {
  id: number;
  left: number;
  right: number;
  size: number;
  distance: number;
}

export interface TreeMergeStep {
  step: number;
  leftSlot: number;
  rightSlot: number;
  leftNodeId: number;
  rightNodeId: number;
  newNodeId: number;
  distance: number;
  newSize: number;
  active: (number | null)[];
  matrix: number[];
}

export interface TreeResponse {
  ok: boolean;
  error?: string;
  rows: number;
  start: number;
  end: number;
  windowLength: number;
  initialDistances: number[];
  longestMatchLens: number[];
  nodes: TreeNode[];
  mergeSteps: TreeMergeStep[];
}

export interface BenchmarkResponse {
  ok: boolean;
  error?: string;
  rows: number;
  sites: number;
  minLength: number;
  repetitions: number;
  matchCount: number;
  bruteRan: boolean;
  correctnessVerified: boolean;
  verificationMode: string;
  pbwtMedianMs: number;
  pbwtMinMs: number;
  pbwtMaxMs: number;
  bruteMedianMs: number;
  bruteMinMs: number;
  bruteMaxMs: number;
  speedup: number;
  counters: {
    bruteComparisons: number;
    pbwtColumnUpdates: number;
    pbwtOrderWrites: number;
    pbwtDivergenceWrites: number;
    emittedMatches: number;
  };
  pbwtRunsMs: number[];
  bruteRunsMs: number[];
}

export interface InspectorItem {
  name: string;
  file: string;
  startLine: number | null;
  endLine: number | null;
  declaration: string;
  memory: string;
  purpose: string;
}

export interface HistoricalBenchmarkRow {
  rows: number;
  sites: number;
  minLength: number;
  matches: number;
  pbwtSeconds: number;
  bruteSeconds: number;
  speedup: number;
  peakKibPbwt: number;
  peakKibBrute: number;
  verification: string;
}

export interface HistoricalBenchmarkResponse {
  ok: boolean;
  sourceFile: string;
  environment: string;
  note: string;
  rows: HistoricalBenchmarkRow[];
}

export interface HealthResponse {
  ok: boolean;
  cBackendReady: boolean;
  binaryPath: string;
  frontendDistReady: boolean;
}

export interface InspectorLiveState {
  structName: string;
  currentOperation: string;
  values: Record<string, string | number>;
}

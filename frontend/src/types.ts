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
  variantsTsv?: string;
  variantMapText?: string;
  labelsTsv?: string;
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

export interface PbwtMatch {
  rowA: number;
  rowB: number;
  start: number;
  end: number;
  length: number;
}

export interface MatchesResponse {
  ok: boolean;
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
  graphThreshold: number;
  adjacencyOffsets: number[];
  adjacency: number[];
  duplicateRepresentatives: number[];
}

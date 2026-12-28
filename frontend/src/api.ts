import type {
  BenchmarkResponse,
  FixtureLoadedResponse,
  FixtureSummary,
  GenerateResponse,
  HealthResponse,
  HistoricalBenchmarkResponse,
  InspectorItem,
  MatchesResponse,
  NearestResponse,
  PbwtTraceResponse,
  TopKResponse,
  TreeResponse,
  ValidateResponse
} from "./types";

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {})
    }
  });
  const data = (await response.json()) as T & { ok?: boolean; error?: string };
  if (!response.ok || data.ok === false) {
    throw new Error(data.error || `Request failed with HTTP ${response.status}`);
  }
  return data;
}

export const api = {
  health: (signal?: AbortSignal) => requestJson<HealthResponse>("/api/health", { signal }),

  listFixtures: (signal?: AbortSignal) =>
    requestJson<{ ok: boolean; fixtures: FixtureSummary[] }>("/api/fixtures", { signal }),

  loadFixture: (id: string, signal?: AbortSignal) =>
    requestJson<FixtureLoadedResponse>(`/api/fixtures/${encodeURIComponent(id)}`, { signal }),

  getInspector: (signal?: AbortSignal) =>
    requestJson<{ ok: boolean; items: Record<string, InspectorItem> }>("/api/inspector", { signal }),

  getHistoricalBenchmarks: (signal?: AbortSignal) =>
    requestJson<HistoricalBenchmarkResponse>("/api/historical-benchmarks", { signal }),

  validateDataset: (panelText: string, signal?: AbortSignal) =>
    requestJson<ValidateResponse>("/api/dataset/validate", {
      method: "POST",
      body: JSON.stringify({ panelText }),
      signal
    }),

  generateDataset: (
    params: { rows: number; sites: number; seed: number; ancestors: number; mutationPercent: number },
    signal?: AbortSignal
  ) =>
    requestJson<GenerateResponse>("/api/dataset/generate", {
      method: "POST",
      body: JSON.stringify(params),
      signal
    }),

  pbwtTrace: (
    params: { panelText: string; windowStart?: number; windowEnd?: number },
    signal?: AbortSignal
  ) =>
    requestJson<PbwtTraceResponse>("/api/pbwt/trace", {
      method: "POST",
      body: JSON.stringify(params),
      signal
    }),

  findMatches: (
    params: {
      panelText: string;
      minLength: number;
      algorithm: "pbwt" | "brute";
      hasRowFilter?: boolean;
      rowFilter?: number;
      hasPairFilter?: boolean;
      pairA?: number;
      pairB?: number;
      offset?: number;
      limit?: number;
    },
    signal?: AbortSignal
  ) =>
    requestJson<MatchesResponse>("/api/matches", {
      method: "POST",
      body: JSON.stringify(params),
      signal
    }),

  topK: (
    params: { panelText: string; minLength: number; k: number; maxEvents?: number },
    signal?: AbortSignal
  ) =>
    requestJson<TopKResponse>("/api/top-k", {
      method: "POST",
      body: JSON.stringify(params),
      signal
    }),

  nearest: (
    params: { panelText: string; row: number; minLength: number },
    signal?: AbortSignal
  ) =>
    requestJson<NearestResponse>("/api/nearest", {
      method: "POST",
      body: JSON.stringify(params),
      signal
    }),

  tree: (
    params: { panelText: string; start: number; end: number },
    signal?: AbortSignal
  ) =>
    requestJson<TreeResponse>("/api/tree", {
      method: "POST",
      body: JSON.stringify(params),
      signal
    }),

  benchmark: (
    params: {
      usePanelText?: boolean;
      panelText?: string;
      rows?: number;
      sites?: number;
      minLength: number;
      seed?: number;
      ancestors?: number;
      mutationPercent?: number;
      repetitions: number;
    },
    signal?: AbortSignal
  ) =>
    requestJson<BenchmarkResponse>("/api/benchmark", {
      method: "POST",
      body: JSON.stringify(params),
      signal
    })
};

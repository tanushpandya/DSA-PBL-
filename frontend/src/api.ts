import type { FixtureLoadedResponse, FixtureSummary, MatchesResponse, TreeResponse, ValidateResponse } from "./types";

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options?.headers ?? {}) }
  });
  const data = (await response.json()) as T & { ok?: boolean; error?: string };
  if (!response.ok || data.ok === false) throw new Error(data.error || `Request failed with HTTP ${response.status}`);
  return data;
}

export const api = {
  listFixtures: (signal?: AbortSignal) =>
    requestJson<{ ok: boolean; fixtures: FixtureSummary[] }>("/api/fixtures", { signal }),
  loadFixture: (id: string, signal?: AbortSignal) =>
    requestJson<FixtureLoadedResponse>(`/api/fixtures/${encodeURIComponent(id)}`, { signal }),
  validateDataset: (panelText: string, signal?: AbortSignal) =>
    requestJson<ValidateResponse>("/api/dataset/validate", {
      method: "POST", body: JSON.stringify({ panelText }), signal
    }),
  findMatches: (params: {
    panelText: string;
    minLength: number;
    algorithm: "pbwt" | "brute";
    hasRowFilter?: boolean;
    rowFilter?: number;
    limit?: number;
  }, signal?: AbortSignal) =>
    requestJson<MatchesResponse>("/api/matches", {
      method: "POST", body: JSON.stringify(params), signal
    }),
  tree: (params: { panelText: string; start: number; end: number }, signal?: AbortSignal) =>
    requestJson<TreeResponse>("/api/tree", {
      method: "POST", body: JSON.stringify(params), signal
    })
};

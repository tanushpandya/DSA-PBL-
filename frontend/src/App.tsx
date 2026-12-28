import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Code2,
  Crosshair,
  Database,
  GitBranch,
  LayoutDashboard,
  Layers,
  ListTree,
  Search
} from "lucide-react";
import { api } from "./api";
import { DataStructureInspector } from "./components/DataStructureInspector";
import { BenchmarksPage } from "./pages/BenchmarksPage";
import { DatasetLabPage } from "./pages/DatasetLabPage";
import { MatchExplorerPage } from "./pages/MatchExplorerPage";
import { NearestMatchPage } from "./pages/NearestMatchPage";
import { OverviewPage } from "./pages/OverviewPage";
import { PbwtArraysPage } from "./pages/PbwtArraysPage";
import { SimilarityTreePage } from "./pages/SimilarityTreePage";
import { TopKHeapPage } from "./pages/TopKHeapPage";
import type {
  ActiveDataset,
  FixtureSummary,
  HealthResponse,
  InspectorItem,
  InspectorLiveState,
  MatchesResponse,
  NavPageId,
  PbwtTraceResponse,
  TopKResponse,
  TreeResponse
} from "./types";

const NAV_ITEMS: { id: NavPageId; label: string; subtitle: string; structs: string[] }[] = [
  {
    id: "overview",
    label: "Overview",
    subtitle: "Active panel summary and core data structures implemented in C",
    structs: ["HaplotypePanel", "PbwtColumn", "MatchHeap", "Distances", "TreeNode"]
  },
  {
    id: "dataset",
    label: "Dataset Lab",
    subtitle: "Manual input, bundled fixtures, file upload, synthetic generation & 1D column-major memory",
    structs: ["HaplotypePanel"]
  },
  {
    id: "pbwt",
    label: "PBWT Arrays",
    subtitle: "Step-by-step stable partitioning, ordering array, divergence updates & O(M) buffer swap",
    structs: ["PbwtColumn", "HaplotypePanel"]
  },
  {
    id: "matches",
    label: "Match Explorer",
    subtitle: "Callback-streamed maximal exact matches with sequence alignment & boundary proof",
    structs: ["PbwtMatch", "MatchList"]
  },
  {
    id: "top-k",
    label: "Top-K Heap",
    subtitle: "Bounded binary min-heap (MatchHeap) retaining K longest matches in O(K) space",
    structs: ["MatchHeap", "PbwtMatch"]
  },
  {
    id: "nearest",
    label: "Nearest Match",
    subtitle: "O(1) callback-based best-match tracking for any target haplotype",
    structs: ["NearestMatch", "PbwtMatch"]
  },
  {
    id: "tree",
    label: "Similarity Tree",
    subtitle: "Pairwise distance matrix and average-linkage binary tree clustering",
    structs: ["Distances", "TreeNode"]
  },
  {
    id: "benchmarks",
    label: "Benchmarks",
    subtitle: "Supporting PBWT vs. brute-force runtime, operation counts & historical report",
    structs: ["MatchList", "PbwtColumn", "HaplotypePanel"]
  }
];

function navIcon(id: NavPageId) {
  switch (id) {
    case "overview":
      return <LayoutDashboard size={15} />;
    case "dataset":
      return <Database size={15} />;
    case "pbwt":
      return <Layers size={15} />;
    case "matches":
      return <Search size={15} />;
    case "top-k":
      return <ListTree size={15} />;
    case "nearest":
      return <Crosshair size={15} />;
    case "tree":
      return <GitBranch size={15} />;
    case "benchmarks":
      return <Activity size={15} />;
  }
}

const FALLBACK_DATASET: ActiveDataset = {
  id: "small-3x5",
  name: "Small Sample Panel (3 × 5)",
  sourceType: "fixture",
  description: "Primary worked example from Durbin (2014) and project specification.",
  panelText: "3 5\n01011\n01111\n11001\n",
  rowCount: 3,
  siteCount: 5,
  allelesIncluded: true,
  alleles: [0, 0, 1, 1, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 1],
  rowsPreview: ["01011", "01111", "11001"],
  revision: 1
};

export function App() {
  const [page, setPage] = useState<NavPageId>("overview");
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [fixtures, setFixtures] = useState<FixtureSummary[]>([]);
  const [inspectorItems, setInspectorItems] = useState<Record<string, InspectorItem>>({});
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(false);
  const [selectedStruct, setSelectedStruct] = useState<string>("PbwtColumn");
  const [liveState, setLiveState] = useState<InspectorLiveState | null>(null);

  const [dataset, setDataset] = useState<ActiveDataset>(FALLBACK_DATASET);
  const [minLength, setMinLength] = useState<number>(2);

  /* Overview summary data derived from C backend whenever active dataset or L changes */
  const [overviewLoading, setOverviewLoading] = useState<boolean>(false);
  const [overviewMatches, setOverviewMatches] = useState<MatchesResponse | null>(null);
  const [overviewPbwt, setOverviewPbwt] = useState<PbwtTraceResponse | null>(null);
  const [overviewTopK, setOverviewTopK] = useState<TopKResponse | null>(null);
  const [overviewTree, setOverviewTree] = useState<TreeResponse | null>(null);
  const [initError, setInitError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    Promise.all([
      api.health(ac.signal),
      api.listFixtures(ac.signal),
      api.getInspector(ac.signal),
      api.loadFixture("small-3x5", ac.signal)
    ])
      .then(([h, fx, insp, defFix]) => {
        setHealth(h);
        setFixtures(fx.fixtures);
        setInspectorItems(insp.items);
        const lines = defFix.panelText.trim().split(/\r?\n/).slice(1);
        setDataset({
          id: defFix.id,
          name: defFix.name,
          sourceType: "fixture",
          description: defFix.description,
          panelText: defFix.panelText,
          rowCount: defFix.rowCount,
          siteCount: defFix.siteCount,
          allelesIncluded: defFix.allelesIncluded,
          alleles: defFix.alleles ?? [],
          rowsPreview: lines.slice(0, 64),
          revision: 2
        });
        setMinLength(defFix.defaultL);
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setInitError(err.message);
      });
    return () => ac.abort();
  }, []);

  /* Recompute overview previews whenever dataset or L changes */
  useEffect(() => {
    const ac = new AbortController();
    setOverviewLoading(true);
    setOverviewMatches(null);
    setOverviewPbwt(null);
    setOverviewTopK(null);
    setOverviewTree(null);

    const tasks: Promise<void>[] = [
      api
        .findMatches(
          { panelText: dataset.panelText, minLength, algorithm: "pbwt", limit: 25 },
          ac.signal
        )
        .then(setOverviewMatches),
      api
        .topK({ panelText: dataset.panelText, minLength, k: 7, maxEvents: 100 }, ac.signal)
        .then(setOverviewTopK)
    ];

    if (dataset.rowCount <= 128) {
      tasks.push(
        api
          .pbwtTrace(
            {
              panelText: dataset.panelText,
              windowStart: 0,
              windowEnd: Math.min(dataset.siteCount, 32)
            },
            ac.signal
          )
          .then(setOverviewPbwt)
      );
    }

    if (dataset.rowCount <= 64) {
      tasks.push(
        api
          .tree({ panelText: dataset.panelText, start: 0, end: dataset.siteCount }, ac.signal)
          .then(setOverviewTree)
      );
    }

    Promise.allSettled(tasks).finally(() => {
      if (!ac.signal.aborted) setOverviewLoading(false);
    });

    return () => ac.abort();
  }, [dataset.revision, dataset.panelText, dataset.rowCount, dataset.siteCount, minLength]);

  const activeNav = useMemo(
    () => NAV_ITEMS.find((n) => n.id === page) ?? NAV_ITEMS[0],
    [page]
  );

  useEffect(() => {
    if (!activeNav.structs.includes(selectedStruct)) {
      setSelectedStruct(activeNav.structs[0]);
    }
  }, [activeNav, selectedStruct]);

  useEffect(() => {
    if (page === "overview" || page === "dataset") {
      setLiveState({
        structName: "HaplotypePanel",
        currentOperation: `Active panel loaded (${dataset.rowCount} rows × ${dataset.siteCount} markers)`,
        values: {
          row_count: dataset.rowCount,
          site_count: dataset.siteCount,
          total_bytes: dataset.rowCount * dataset.siteCount,
          indexing: "alleles[site * row_count + row]"
        }
      });
    }
  }, [page, dataset.rowCount, dataset.siteCount]);

  const handleActivateDataset = useCallback((next: ActiveDataset, suggestedL?: number) => {
    setDataset(next);
    if (suggestedL !== undefined) {
      setMinLength(suggestedL);
    } else {
      setMinLength((prev) => Math.max(1, Math.min(prev, next.siteCount)));
    }
  }, []);

  const handleUpdateInspector = useCallback((state: InspectorLiveState) => {
    setLiveState(state);
    setSelectedStruct(state.structName);
  }, []);

  async function quickSwitchFixture(id: string) {
    if (!id) return;
    try {
      const res = await api.loadFixture(id);
      const lines = res.panelText.trim().split(/\r?\n/).slice(1);
      handleActivateDataset(
        {
          id: res.id,
          name: res.name,
          sourceType: "fixture",
          description: res.description,
          panelText: res.panelText,
          rowCount: res.rowCount,
          siteCount: res.siteCount,
          allelesIncluded: res.allelesIncluded,
          alleles: res.alleles ?? [],
          rowsPreview: lines.slice(0, 64),
          revision: dataset.revision + 1
        },
        res.defaultL
      );
    } catch {
      /* errors surface on Dataset Lab */
    }
  }

  return (
    <div className={`app-shell ${inspectorOpen ? "inspector-open" : ""}`}>
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="brand-box">
          <div className="brand-title">
            <Layers size={18} color="#14b8a6" />
            <span>PBWT Studio</span>
          </div>
          <div className="brand-sub">Haplotype Similarity Analysis · C11</div>
        </div>

        <nav className="nav-list" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item, idx) => (
            <button
              key={item.id}
              type="button"
              className={`nav-item ${page === item.id ? "active" : ""}`}
              onClick={() => setPage(item.id)}
            >
              {navIcon(item.id)}
              <span>{item.label}</span>
              <span className="nav-badge">{idx + 1}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-footer">
          <div className="dataset-pill">
            <div className="dataset-pill-label">Active Dataset</div>
            <div className="dataset-pill-name" title={dataset.name}>
              {dataset.name}
            </div>
            <div className="dataset-pill-dims">
              M={dataset.rowCount} · N={dataset.siteCount} · L={minLength}
            </div>
          </div>

          <div className="health-row">
            <span className={`status-dot ${health?.cBackendReady ? "ok" : "err"}`} />
            <span>
              {health?.cBackendReady ? "C11 Backend Connected" : "C Backend Unavailable"}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="main-area">
        <header className="top-header">
          <div className="header-title-wrap">
            <h1 className="header-title">{activeNav.label}</h1>
            <p className="header-subtitle">{activeNav.subtitle}</p>
          </div>

          <div className="header-controls">
            {fixtures.length > 0 && (
              <label className="control-group">
                <span>Quick Fixture:</span>
                <select
                  className="select-field"
                  value={fixtures.some((f) => f.id === dataset.id) ? dataset.id : ""}
                  onChange={(e) => quickSwitchFixture(e.target.value)}
                >
                  <option value="" disabled>
                    Custom / Generated
                  </option>
                  {fixtures.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="control-group">
              <span>L:</span>
              <input
                type="number"
                min={1}
                max={Math.max(1, dataset.siteCount)}
                className="input-field mono"
                style={{ width: 62 }}
                value={minLength}
                onChange={(e) => setMinLength(Math.max(1, Number(e.target.value) || 1))}
                aria-label="Global minimum match length L"
              />
            </label>

            <button
              type="button"
              className={`btn ${inspectorOpen ? "btn-active" : ""}`}
              onClick={() => setInspectorOpen((o) => !o)}
            >
              <Code2 size={14} />
              <span>{inspectorOpen ? "Hide DS Inspector" : "DS Inspector"}</span>
            </button>
          </div>
        </header>

        <div className="page-scroll">
          {initError && (
            <div className="notice err" style={{ marginBottom: 14 }}>
              Backend initialization error: {initError}
            </div>
          )}

          {page === "overview" && (
            <OverviewPage
              dataset={dataset}
              minLength={minLength}
              matchesData={overviewMatches}
              pbwtData={overviewPbwt}
              topKData={overviewTopK}
              treeData={overviewTree}
              loading={overviewLoading}
              onNavigate={setPage}
            />
          )}

          {page === "dataset" && (
            <DatasetLabPage
              dataset={dataset}
              fixtures={fixtures}
              onActivateDataset={handleActivateDataset}
            />
          )}

          {page === "pbwt" && (
            <PbwtArraysPage dataset={dataset} onUpdateInspector={handleUpdateInspector} />
          )}

          {page === "matches" && (
            <MatchExplorerPage
              dataset={dataset}
              minLength={minLength}
              onChangeMinLength={setMinLength}
              onUpdateInspector={handleUpdateInspector}
            />
          )}

          {page === "top-k" && (
            <TopKHeapPage
              dataset={dataset}
              minLength={minLength}
              onChangeMinLength={setMinLength}
              onUpdateInspector={handleUpdateInspector}
            />
          )}

          {page === "nearest" && (
            <NearestMatchPage
              dataset={dataset}
              minLength={minLength}
              onChangeMinLength={setMinLength}
              onUpdateInspector={handleUpdateInspector}
            />
          )}

          {page === "tree" && (
            <SimilarityTreePage dataset={dataset} onUpdateInspector={handleUpdateInspector} />
          )}

          {page === "benchmarks" && (
            <BenchmarksPage
              dataset={dataset}
              minLength={minLength}
              onUpdateInspector={handleUpdateInspector}
            />
          )}
        </div>
      </main>

      {/* Collapsible Data Structure Inspector */}
      <DataStructureInspector
        isOpen={inspectorOpen}
        onClose={() => setInspectorOpen(false)}
        items={inspectorItems}
        relevantStructs={activeNav.structs}
        selectedStruct={selectedStruct}
        onSelectStruct={setSelectedStruct}
        liveState={liveState}
      />
    </div>
  );
}

import {
  Activity,
  ArrowRight,
  Binary,
  Clock,
  GitBranch,
  Grid,
  Layers,
  ListTree
} from "lucide-react";
import type {
  ActiveDataset,
  MatchesResponse,
  NavPageId,
  PbwtTraceResponse,
  TopKResponse,
  TreeResponse
} from "../types";

interface Props {
  dataset: ActiveDataset;
  minLength: number;
  matchesData: MatchesResponse | null;
  pbwtData: PbwtTraceResponse | null;
  topKData: TopKResponse | null;
  treeData: TreeResponse | null;
  loading: boolean;
  onNavigate: (page: NavPageId) => void;
}

export function OverviewPage({
  dataset,
  minLength,
  matchesData,
  pbwtData,
  topKData,
  treeData,
  loading,
  onNavigate
}: Props) {
  const previewRows = dataset.rowsPreview.slice(0, 12);
  const previewSites = Math.min(dataset.siteCount, 32);

  const lastFrame =
    pbwtData && pbwtData.frames.length > 0 ? pbwtData.frames[pbwtData.frames.length - 1] : null;
  const miniHeap = topKData?.results.slice(0, 7) ?? [];
  const distRows = treeData ? Math.min(treeData.rows, 6) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* KPI Strip */}
      <div className="kpi-strip">
        <div className="kpi-box">
          <div className="kpi-label">Haplotypes (M)</div>
          <div className="kpi-value">{dataset.rowCount}</div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Genetic Markers (N)</div>
          <div className="kpi-value">{dataset.siteCount}</div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Min Match Length (L)</div>
          <div className="kpi-value" style={{ color: "#fcd34d" }}>
            {minLength}
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Qualifying Matches</div>
          <div className="kpi-value" style={{ color: "#5eead4" }}>
            {loading && !matchesData ? "…" : (matchesData?.totalUnfiltered ?? 0).toLocaleString()}
          </div>
        </div>
        <div className="kpi-box">
          <div className="kpi-label">Active Dataset</div>
          <div className="kpi-value small-text" title={dataset.name}>
            {dataset.name}
          </div>
        </div>
      </div>

      {/* Binary Haplotype Panel Preview */}
      <div className="panel-card">
        <div className="panel-card-header">
          <div>
            <h2 className="panel-card-title">
              <Binary size={15} color="#14b8a6" />
              <span>Active Binary Haplotype Panel Preview</span>
            </h2>
            <p className="panel-card-sub">
              {dataset.description} — Stored in column-major order (
              <span className="mono">alleles[site * {dataset.rowCount} + row]</span>).
            </p>
          </div>
          <button type="button" className="btn" onClick={() => onNavigate("dataset")}>
            <span>Open Dataset Lab</span>
            <ArrowRight size={13} />
          </button>
        </div>

        <div className="scroll-box" style={{ padding: 10 }}>
          {previewRows.length > 0 ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 4, marginBottom: 2 }}>
                <span className="mono" style={{ width: 58, fontSize: 10, color: "var(--text-muted)" }}>
                  ROW \ COL
                </span>
                {Array.from({ length: previewSites }, (_, c) => (
                  <span
                    key={c}
                    className="mono"
                    style={{
                      width: 22,
                      textAlign: "center",
                      fontSize: 10,
                      color: "var(--text-muted)"
                    }}
                  >
                    {c}
                  </span>
                ))}
                {dataset.siteCount > previewSites && (
                  <span className="mono" style={{ fontSize: 10, color: "var(--text-muted)" }}>
                    … +{dataset.siteCount - previewSites} cols
                  </span>
                )}
              </div>
              {previewRows.map((rowStr, rIdx) => (
                <div key={rIdx} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <span
                    className="mono"
                    style={{ width: 58, fontSize: 11, color: "var(--text-secondary)" }}
                  >
                    row {rIdx}
                  </span>
                  {rowStr
                    .slice(0, previewSites)
                    .split("")
                    .map((bit, cIdx) => (
                      <span key={cIdx} className={`bit-cell ${bit === "0" ? "bit-0" : "bit-1"}`}>
                        {bit}
                      </span>
                    ))}
                </div>
              ))}
              {dataset.rowCount > previewRows.length && (
                <div className="mono" style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                  Showing first {previewRows.length} of {dataset.rowCount} rows.
                </div>
              )}
            </div>
          ) : (
            <div className="notice">
              Large panel ({dataset.rowCount} × {dataset.siteCount}) loaded in C backend. Open Dataset Lab
              for windowed memory inspection.
            </div>
          )}
        </div>
      </div>

      {/* Four Major Data Structure Cards */}
      <div className="grid-2">
        {/* Card 1: PBWT Arrays */}
        <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="panel-card-header" style={{ marginBottom: 0 }}>
            <div>
              <h3 className="panel-card-title">
                <Layers size={15} color="#14b8a6" />
                <span>1. PBWT Ordering & Divergence Arrays</span>
              </h3>
              <p className="panel-card-sub">
                Reusable <span className="mono">current</span> &amp; <span className="mono">next</span>{" "}
                buffers (<span className="mono">O(M)</span> auxiliary space)
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => onNavigate("pbwt")}>
              <span>Explore</span>
              <ArrowRight size={13} />
            </button>
          </div>

          {lastFrame ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                State at boundary k = {lastFrame.prefixEnd} (first {Math.min(8, lastFrame.orderAfter.length)}{" "}
                ranks):
              </div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {lastFrame.orderAfter.slice(0, 8).map((rowId, rank) => (
                  <div
                    key={rank}
                    style={{
                      background: "var(--bg-inset)",
                      border: "1px solid var(--border)",
                      borderRadius: 4,
                      padding: "4px 8px",
                      fontSize: 11
                    }}
                  >
                    <div className="mono" style={{ color: "var(--text-muted)", fontSize: 10 }}>
                      r{rank}
                    </div>
                    <div className="mono" style={{ color: "#5eead4", fontWeight: 700 }}>
                      row {rowId}
                    </div>
                    <div className="mono" style={{ color: "#fcd34d", fontSize: 10 }}>
                      d={rank === 0 ? "0*" : lastFrame.divAfter[rank]}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                Swap model: <span className="tag teal">current.order ↔ next.order</span>{" "}
                <span className="tag amber">current.divergence ↔ next.divergence</span>
              </div>
            </div>
          ) : (
            <div className="notice">
              {dataset.rowCount > 128
                ? "Dataset exceeds 128-row trace limit; open PBWT Arrays for windowed summary."
                : "Computing PBWT state…"}
            </div>
          )}
        </div>

        {/* Card 2: Binary Min-Heap */}
        <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="panel-card-header" style={{ marginBottom: 0 }}>
            <div>
              <h3 className="panel-card-title">
                <ListTree size={15} color="#f59e0b" />
                <span>2. Binary Min-Heap (Top-K Matches)</span>
              </h3>
              <p className="panel-card-sub">
                Contiguous <span className="mono">MatchHeap</span> array retaining K strongest runs (
                <span className="mono">O(K)</span> space)
              </p>
            </div>
            <button type="button" className="btn" onClick={() => onNavigate("top-k")}>
              <span>Explore</span>
              <ArrowRight size={13} />
            </button>
          </div>

          {miniHeap.length > 0 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <svg width="160" height="86" viewBox="0 0 160 86" aria-label="Mini Heap Tree">
                {miniHeap.slice(0, 7).map((m, idx) => {
                  const coords = [
                    [80, 16],
                    [42, 44],
                    [118, 44],
                    [22, 72],
                    [62, 72],
                    [98, 72],
                    [138, 72]
                  ];
                  const [x, y] = coords[idx];
                  const p = Math.floor((idx - 1) / 2);
                  return (
                    <g key={idx}>
                      {idx > 0 && (
                        <line
                          x1={coords[p][0]}
                          y1={coords[p][1]}
                          x2={x}
                          y2={y}
                          stroke="#334663"
                          strokeWidth="1.2"
                        />
                      )}
                      <circle
                        cx={x}
                        cy={y}
                        r={11}
                        fill={idx === 0 ? "rgba(245, 158, 11, 0.22)" : "#172131"}
                        stroke={idx === 0 ? "#f59e0b" : "#14b8a6"}
                        strokeWidth="1.3"
                      />
                      <text
                        x={x}
                        y={y + 3}
                        textAnchor="middle"
                        fill="#e2e8f0"
                        fontSize="9"
                        fontFamily="monospace"
                      >
                        L{m.length}
                      </text>
                    </g>
                  );
                })}
              </svg>
              <div style={{ flex: 1, fontSize: 12, color: "var(--text-secondary)" }}>
                <div>
                  Top retained length:{" "}
                  <span className="mono" style={{ color: "#5eead4", fontWeight: 700 }}>
                    {miniHeap[0].length}
                  </span>
                </div>
                <div style={{ marginTop: 4 }}>
                  Streamed records:{" "}
                  <span className="mono">{topKData?.totalStreamedMatches ?? 0}</span>
                </div>
                <div style={{ marginTop: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  Min-heap keeps weakest retained match at root index 0 for O(log K) replacement.
                </div>
              </div>
            </div>
          ) : (
            <div className="notice">No qualifying matches ≥ L={minLength} for Top-K heap preview.</div>
          )}
        </div>

        {/* Card 3: Distance Matrix */}
        <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="panel-card-header" style={{ marginBottom: 0 }}>
            <div>
              <h3 className="panel-card-title">
                <Grid size={15} color="#38bdf8" />
                <span>3. Pairwise Distance Matrix</span>
              </h3>
              <p className="panel-card-sub">
                Flat <span className="mono">M × M</span> double array:{" "}
                <span className="mono">1 - longest_run / W</span>
              </p>
            </div>
            <button type="button" className="btn" onClick={() => onNavigate("tree")}>
              <span>Explore</span>
              <ArrowRight size={13} />
            </button>
          </div>

          {treeData && distRows > 0 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${distRows}, 20px)`,
                  gap: 2
                }}
              >
                {Array.from({ length: distRows }, (_, r) =>
                  Array.from({ length: distRows }, (_, c) => {
                    const d = treeData.initialDistances[r * treeData.rows + c];
                    const intensity = Math.max(0.12, 1 - d);
                    return (
                      <div
                        key={`${r}-${c}`}
                        title={`(${r}, ${c}): d=${d.toFixed(2)}`}
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 2,
                          background:
                            r === c
                              ? "#1e293b"
                              : `rgba(20, 184, 166, ${intensity.toFixed(2)})`,
                          border: "1px solid var(--border)"
                        }}
                      />
                    );
                  })
                )}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                <div>
                  Matrix size:{" "}
                  <span className="mono">
                    {treeData.rows} × {treeData.rows}
                  </span>
                </div>
                <div style={{ marginTop: 4, fontSize: 11, color: "var(--text-muted)" }}>
                  Teal cells indicate closer haplotypes (longer shared runs).
                </div>
              </div>
            </div>
          ) : (
            <div className="notice">
              {dataset.rowCount > 64
                ? "Matrix preview capped at M <= 64 due to O(M²) quadratic memory."
                : "Computing distance matrix…"}
            </div>
          )}
        </div>

        {/* Card 4: Binary Similarity Tree */}
        <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="panel-card-header" style={{ marginBottom: 0 }}>
            <div>
              <h3 className="panel-card-title">
                <GitBranch size={15} color="#10b981" />
                <span>4. Binary Similarity Tree</span>
              </h3>
              <p className="panel-card-sub">
                Average-linkage dendrogram in <span className="mono">TreeNode[2M - 1]</span>
              </p>
            </div>
            <button type="button" className="btn" onClick={() => onNavigate("tree")}>
              <span>Explore</span>
              <ArrowRight size={13} />
            </button>
          </div>

          {treeData && treeData.nodes.length > 0 ? (
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              <svg width="160" height="80" viewBox="0 0 160 80" aria-label="Mini Dendrogram">
                <line x1="30" y1="64" x2="30" y2="36" stroke="#14b8a6" strokeWidth="1.5" />
                <line x1="75" y1="64" x2="75" y2="36" stroke="#14b8a6" strokeWidth="1.5" />
                <line x1="30" y1="36" x2="75" y2="36" stroke="#14b8a6" strokeWidth="1.5" />
                <line x1="52" y1="36" x2="52" y2="16" stroke="#f59e0b" strokeWidth="1.5" />
                <line x1="125" y1="64" x2="125" y2="16" stroke="#14b8a6" strokeWidth="1.5" />
                <line x1="52" y1="16" x2="125" y2="16" stroke="#f59e0b" strokeWidth="1.5" />
                <circle cx="52" cy="36" r="3" fill="#14b8a6" />
                <circle cx="88" cy="16" r="3.5" fill="#f59e0b" />
              </svg>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                <div>
                  Total TreeNodes: <span className="mono">{treeData.nodes.length}</span> (
                  <span className="mono">{treeData.rows}</span> leaves +{" "}
                  <span className="mono">{Math.max(0, treeData.rows - 1)}</span> merges)
                </div>
                {treeData.mergeSteps.length > 0 && (
                  <div style={{ marginTop: 4 }}>
                    Root merge distance:{" "}
                    <span className="mono" style={{ color: "#fcd34d" }}>
                      {treeData.mergeSteps[treeData.mergeSteps.length - 1].distance.toFixed(4)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="notice">
              {dataset.rowCount > 64
                ? "Dendrogram preview capped at M <= 64 (O(M³) clustering)."
                : "Computing similarity tree…"}
            </div>
          )}
        </div>
      </div>

      {/* Supporting Secondary Benchmark Card */}
      <div
        className="panel-card"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 16,
          padding: "11px 16px"
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Clock size={16} color="var(--text-secondary)" />
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              Supporting Module: PBWT vs. Brute-Force Benchmarks
            </div>
            <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              Verify exact record equivalence and compare <span className="mono">O(MN + R)</span>{" "}
              PBWT against <span className="mono">O(M²N)</span> pairwise scanning in C.
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {matchesData && (
            <span className="tag teal">
              <Activity size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
              {matchesData.elapsedMs.toFixed(3)} ms
            </span>
          )}
          <button type="button" className="btn" onClick={() => onNavigate("benchmarks")}>
            <span>Open Benchmarks</span>
            <ArrowRight size={13} />
          </button>
        </div>
      </div>
    </div>
  );
}

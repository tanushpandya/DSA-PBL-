import { useEffect, useState } from "react";
import {
  FastForward,
  GitBranch,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  ZoomIn,
  ZoomOut
} from "lucide-react";
import { api } from "../api";
import type { ActiveDataset, InspectorLiveState, TreeNode, TreeResponse } from "../types";

interface Props {
  dataset: ActiveDataset;
  onUpdateInspector: (state: InspectorLiveState) => void;
}

export function SimilarityTreePage({ dataset, onUpdateInspector }: Props) {
  const [startSite, setStartSite] = useState<number>(0);
  const [endSite, setEndSite] = useState<number>(dataset.siteCount);
  const [data, setData] = useState<TreeResponse | null>(null);
  const [mergeStepIdx, setMergeStepIdx] = useState<number>(-1);
  const [playing, setPlaying] = useState<boolean>(false);
  const [selectedCell, setSelectedCell] = useState<{ a: number; b: number } | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<number | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setStartSite(0);
    setEndSite(dataset.siteCount);
    setMergeStepIdx(-1);
    setSelectedCell(null);
    setSelectedNodeId(null);
    setPlaying(false);
  }, [dataset.revision, dataset.siteCount]);

  useEffect(() => {
    if (dataset.rowCount > 64) {
      setData(null);
      setError(
        `Similarity clustering requires O(M²) distance matrix and O(M³) merge time; visualization is capped at M <= 64 haplotypes (current dataset has ${dataset.rowCount}).`
      );
      return;
    }
    if (startSite >= endSite || endSite > dataset.siteCount) {
      setError("Marker window must satisfy 0 <= start < end <= siteCount.");
      return;
    }

    const ac = new AbortController();
    setLoading(true);
    setError(null);
    api
      .tree({ panelText: dataset.panelText, start: startSite, end: endSite }, ac.signal)
      .then((res) => {
        setData(res);
        setMergeStepIdx(res.mergeSteps.length > 0 ? res.mergeSteps.length - 1 : -1);
        setSelectedNodeId(res.nodes.length > 0 ? res.nodes.length - 1 : null);
        if (res.rows >= 2) {
          setSelectedCell({ a: 0, b: 1 });
        }
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => setLoading(false));

    return () => ac.abort();
  }, [dataset.panelText, dataset.rowCount, dataset.siteCount, startSite, endSite]);

  useEffect(() => {
    if (!playing || !data || data.mergeSteps.length === 0) return;
    const t = setInterval(() => {
      setMergeStepIdx((prev) => {
        if (prev + 1 >= data.mergeSteps.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 900);
    return () => clearInterval(t);
  }, [playing, data]);

  const activeStep =
    data && mergeStepIdx >= 0 && mergeStepIdx < data.mergeSteps.length
      ? data.mergeSteps[mergeStepIdx]
      : null;

  useEffect(() => {
    if (!data) return;
    const selNode = selectedNodeId !== null ? data.nodes[selectedNodeId] : undefined;
    onUpdateInspector({
      structName: "TreeNode",
      currentOperation: activeStep
        ? `cluster() step ${activeStep.step + 1}/${data.mergeSteps.length}: merge (${activeStep.leftNodeId}, ${activeStep.rightNodeId}) -> node ${activeStep.newNodeId}`
        : `Distances initialized for [${data.start}, ${data.end})`,
      values: {
        rows_M: data.rows,
        window: `[${data.start}, ${data.end}) (W=${data.windowLength})`,
        totalTreeNodes: data.nodes.length,
        selectedNode: selNode
          ? `id=${selNode.id}, size=${selNode.size}, dist=${selNode.distance.toFixed(4)}, L=${selNode.left}, R=${selNode.right}`
          : "none",
        complexity: "O(M²) matrix space, O(M³) clustering time"
      }
    });
  }, [data, activeStep, selectedNodeId, onUpdateInspector]);

  const currentMatrix = activeStep ? activeStep.matrix : data?.initialDistances ?? [];
  const activeArray = activeStep
    ? activeStep.active
    : data
    ? Array.from({ length: data.rows }, (_, i) => i)
    : [];

  /* Compute dendrogram layout using post-order leaf ordering */
  const leafOrder: number[] = [];
  if (data && data.nodes.length > 0) {
    const rootId = data.nodes.length - 1;
    const walk = (id: number) => {
      const node = data.nodes[id];
      if (!node) return;
      if (node.size === 1) {
        leafOrder.push(id);
        return;
      }
      walk(node.left);
      walk(node.right);
    };
    walk(rootId);
  }

  const leafX = new Map<number, number>();
  const leafSpacing = Math.max(44, Math.min(72, 540 / Math.max(1, leafOrder.length)));
  const svgW = Math.max(440, leafOrder.length * leafSpacing + 70);
  const svgH = 290;
  leafOrder.forEach((leafId, idx) => {
    leafX.set(leafId, 45 + idx * leafSpacing);
  });

  const nodePos = new Map<number, { x: number; y: number }>();
  if (data) {
    const maxDist = Math.max(
      0.01,
      ...data.nodes.map((n) => (n.size > 1 ? n.distance : 0))
    );
    const bottomY = svgH - 36;
    const topY = 28;
    for (const node of data.nodes) {
      if (node.size === 1) {
        nodePos.set(node.id, { x: leafX.get(node.id) ?? 45, y: bottomY });
      } else {
        const lp = nodePos.get(node.left);
        const rp = nodePos.get(node.right);
        const x = lp && rp ? (lp.x + rp.x) / 2 : 45;
        const y = bottomY - (node.distance / Math.max(1, maxDist)) * (bottomY - topY);
        nodePos.set(node.id, { x, y });
      }
    }
  }

  const visibleStepLimit = activeStep ? activeStep.newNodeId : (data?.rows ?? 0) - 1;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Marker Window & Playback Controls */}
      <div className="panel-card" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Window Start</span>
          <input
            type="number"
            min={0}
            max={Math.max(0, endSite - 1)}
            className="input-field mono"
            style={{ width: 80 }}
            value={startSite}
            onChange={(e) => setStartSite(Math.max(0, Number(e.target.value) || 0))}
          />
        </label>

        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Window End</span>
          <input
            type="number"
            min={startSite + 1}
            max={dataset.siteCount}
            className="input-field mono"
            style={{ width: 80 }}
            value={endSite}
            onChange={(e) =>
              setEndSite(Math.max(startSite + 1, Math.min(dataset.siteCount, Number(e.target.value) || 1)))
            }
          />
        </label>

        <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!data || data.mergeSteps.length === 0}
            onClick={() => {
              if (!data) return;
              if (mergeStepIdx >= data.mergeSteps.length - 1) setMergeStepIdx(-1);
              setPlaying((p) => !p);
            }}
          >
            {playing ? <Pause size={13} /> : <Play size={13} />}
            <span>{playing ? "Pause" : "Animate Merges"}</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={mergeStepIdx < 0}
            onClick={() => setMergeStepIdx((s) => Math.max(-1, s - 1))}
          >
            <SkipBack size={13} />
          </button>
          <button
            type="button"
            className="btn"
            disabled={!data || mergeStepIdx + 1 >= data.mergeSteps.length}
            onClick={() => setMergeStepIdx((s) => s + 1)}
          >
            <SkipForward size={13} />
          </button>
          <button
            type="button"
            className="btn"
            disabled={!data}
            onClick={() => {
              setPlaying(false);
              setMergeStepIdx(-1);
            }}
          >
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            className="btn"
            disabled={!data}
            onClick={() => {
              setPlaying(false);
              setMergeStepIdx((data?.mergeSteps.length ?? 1) - 1);
            }}
          >
            <FastForward size={13} />
          </button>
        </div>

        <div className="notice info" style={{ flex: 1, minWidth: 260 }}>
          Hierarchical similarity dendrogram represented as an array-indexed binary tree (
          <span className="mono">TreeNode</span>), <strong>not</strong> a BST and{" "}
          <strong>not</strong> biological ancestry.
        </div>
      </div>

      {error && <div className="notice err">{error}</div>}
      {loading && <div className="notice">Computing distances and average-linkage clustering in C…</div>}

      {data && (
        <>
          {activeStep ? (
            <div className="panel-card" style={{ padding: "10px 14px", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <div>
                <span className="tag amber" style={{ marginRight: 8 }}>
                  Merge Step {activeStep.step + 1} / {data.mergeSteps.length}
                </span>
                <span style={{ fontSize: 13 }}>
                  Merged cluster <strong className="mono">#{activeStep.leftNodeId}</strong> &amp;{" "}
                  <strong className="mono">#{activeStep.rightNodeId}</strong> into{" "}
                  <strong className="mono" style={{ color: "#5eead4" }}>
                    node {activeStep.newNodeId}
                  </strong>{" "}
                  at distance <span className="mono">{activeStep.distance.toFixed(6)}</span> (size{" "}
                  {activeStep.newSize})
                </span>
              </div>
              <div className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                active[] = [{activeArray.map((v) => (v === null ? "∅" : v)).join(", ")}]
              </div>
            </div>
          ) : (
            <div className="panel-card" style={{ padding: "10px 14px" }}>
              <span className="tag">Initial State (Step 0)</span>{" "}
              <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                Each haplotype starts as its own singleton leaf cluster in{" "}
                <span className="mono">active[0..{data.rows - 1}]</span>.
              </span>
            </div>
          )}

          {/* Heatmap + Dendrogram */}
          <div className="grid-2">
            {/* Distance Matrix Heatmap */}
            <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="panel-card-header" style={{ marginBottom: 0 }}>
                <h3 className="panel-card-title">1. Distance Matrix Heatmap (Distances)</h3>
                <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  d = 1 - longest / {data.windowLength}
                </span>
              </div>

              <div className="scroll-box" style={{ padding: 10, maxHeight: 320 }}>
                <div style={{ display: "inline-block" }}>
                  <div style={{ display: "flex", gap: 2, marginBottom: 2, paddingLeft: 28 }}>
                    {Array.from({ length: Math.min(data.rows, 20) }, (_, c) => (
                      <span
                        key={c}
                        className="mono"
                        style={{ width: 32, textAlign: "center", fontSize: 10, color: "var(--text-muted)" }}
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                  {Array.from({ length: Math.min(data.rows, 20) }, (_, r) => (
                    <div key={r} style={{ display: "flex", gap: 2, marginBottom: 2, alignItems: "center" }}>
                      <span className="mono" style={{ width: 26, fontSize: 10, color: "var(--text-muted)" }}>
                        {r}
                      </span>
                      {Array.from({ length: Math.min(data.rows, 20) }, (_, c) => {
                        const d = currentMatrix[r * data.rows + c] ?? 1;
                        const isPair =
                          activeStep &&
                          ((r === activeStep.leftSlot && c === activeStep.rightSlot) ||
                            (r === activeStep.rightSlot && c === activeStep.leftSlot));
                        const isSelected =
                          selectedCell &&
                          ((selectedCell.a === r && selectedCell.b === c) ||
                            (selectedCell.a === c && selectedCell.b === r));
                        const alpha = r === c ? 0.08 : Math.max(0.14, 1 - d * 0.85);
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setSelectedCell({ a: r, b: c })}
                            style={{
                              width: 32,
                              height: 24,
                              padding: 0,
                              fontSize: 10,
                              fontFamily: "var(--font-mono)",
                              cursor: "pointer",
                              borderRadius: 3,
                              color: r === c ? "var(--text-muted)" : "#e2e8f0",
                              background:
                                r === c
                                  ? "#0f172a"
                                  : isPair
                                  ? "rgba(245, 158, 11, 0.38)"
                                  : `rgba(20, 184, 166, ${alpha.toFixed(2)})`,
                              border: `1px solid ${
                                isSelected ? "#38bdf8" : isPair ? "#f59e0b" : "var(--border)"
                              }`
                            }}
                          >
                            {d.toFixed(2)}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>

              {selectedCell && (
                <div className="notice info">
                  <div className="mono">
                    Pair ({selectedCell.a}, {selectedCell.b}) · Initial longest exact match ={" "}
                    {data.longestMatchLens[selectedCell.a * data.rows + selectedCell.b]} /{" "}
                    {data.windowLength} markers
                  </div>
                  <div className="mono" style={{ marginTop: 2 }}>
                    Initial distance = 1 -{" "}
                    {data.longestMatchLens[selectedCell.a * data.rows + selectedCell.b]}/
                    {data.windowLength} ={" "}
                    {(data.initialDistances[selectedCell.a * data.rows + selectedCell.b] ?? 1).toFixed(
                      6
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Dendrogram SVG */}
            <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="panel-card-header" style={{ marginBottom: 0 }}>
                <h3 className="panel-card-title">
                  <GitBranch size={14} color="#10b981" />
                  <span>2. Hierarchical Dendrogram (TreeNode[])</span>
                </h3>
                <div style={{ display: "flex", gap: 4 }}>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))}
                    title="Zoom Out"
                  >
                    <ZoomOut size={13} />
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.2).toFixed(1)))}
                    title="Zoom In"
                  >
                    <ZoomIn size={13} />
                  </button>
                </div>
              </div>

              <div className="scroll-box" style={{ padding: 8, maxHeight: 340 }}>
                <svg
                  width={svgW * zoom}
                  height={svgH * zoom}
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  aria-label="Similarity Dendrogram"
                >
                  {data.nodes
                    .filter((n: TreeNode) => n.size > 1 && n.id <= visibleStepLimit)
                    .map((n: TreeNode) => {
                      const p = nodePos.get(n.id);
                      const l = nodePos.get(n.left);
                      const r = nodePos.get(n.right);
                      if (!p || !l || !r) return null;
                      const isActive = activeStep?.newNodeId === n.id;
                      const strokeColor = isActive ? "#f59e0b" : "#14b8a6";
                      return (
                        <g key={`branch-${n.id}`}>
                          <line x1={l.x} y1={l.y} x2={l.x} y2={p.y} stroke={strokeColor} strokeWidth={1.8} />
                          <line x1={r.x} y1={r.y} x2={r.x} y2={p.y} stroke={strokeColor} strokeWidth={1.8} />
                          <line x1={l.x} y1={p.y} x2={r.x} y2={p.y} stroke={strokeColor} strokeWidth={1.8} />
                        </g>
                      );
                    })}

                  {data.nodes
                    .filter((n: TreeNode) => n.size === 1 || n.id <= visibleStepLimit)
                    .map((n: TreeNode) => {
                      const pos = nodePos.get(n.id);
                      if (!pos) return null;
                      const isLeaf = n.size === 1;
                      const isSel = selectedNodeId === n.id;
                      return (
                        <g
                          key={`tn-${n.id}`}
                          style={{ cursor: "pointer" }}
                          onClick={() => setSelectedNodeId(n.id)}
                        >
                          <circle
                            cx={pos.x}
                            cy={pos.y}
                            r={isLeaf ? 8 : 6}
                            fill={isSel ? "#f59e0b" : isLeaf ? "#172131" : "#10b981"}
                            stroke={isSel ? "#fcd34d" : "#5eead4"}
                            strokeWidth={1.5}
                          />
                          {isLeaf ? (
                            <text
                              x={pos.x}
                              y={pos.y + 20}
                              textAnchor="middle"
                              fill="#e2e8f0"
                              fontSize="10.5"
                              fontFamily="monospace"
                            >
                              row {n.id}
                            </text>
                          ) : (
                            <text
                              x={pos.x}
                              y={pos.y - 9}
                              textAnchor="middle"
                              fill="#fcd34d"
                              fontSize="9.5"
                              fontFamily="monospace"
                            >
                              {n.distance.toFixed(2)} ({n.size})
                            </text>
                          )}
                        </g>
                      );
                    })}
                </svg>
              </div>
            </div>
          </div>

          {/* Underlying TreeNode Array Table */}
          <div className="panel-card">
            <div className="panel-card-header">
              <h3 className="panel-card-title">
                Underlying <span className="mono">TreeNode[0..{data.nodes.length - 1}]</span> Array
              </h3>
            </div>
            <div className="scroll-box" style={{ maxHeight: 200 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Node ID</th>
                    <th>Kind</th>
                    <th>Left Child</th>
                    <th>Right Child</th>
                    <th>Cluster Size</th>
                    <th>Merge Distance</th>
                  </tr>
                </thead>
                <tbody>
                  {data.nodes.map((n) => (
                    <tr
                      key={n.id}
                      className={selectedNodeId === n.id ? "selected-row" : undefined}
                      style={{ cursor: "pointer" }}
                      onClick={() => setSelectedNodeId(n.id)}
                    >
                      <td className="mono">{n.id}</td>
                      <td>
                        <span className={`tag ${n.size === 1 ? "" : "teal"}`}>
                          {n.size === 1 ? "LEAF" : "MERGE"}
                        </span>
                      </td>
                      <td className="mono">{n.size === 1 ? "—" : n.left}</td>
                      <td className="mono">{n.size === 1 ? "—" : n.right}</td>
                      <td className="mono">{n.size}</td>
                      <td className="mono">{n.size === 1 ? "0.000000" : n.distance.toFixed(6)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

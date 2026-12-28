import { useEffect, useState } from "react";
import { FastForward, Pause, Play, RotateCcw, SkipBack, SkipForward } from "lucide-react";
import { api } from "../api";
import type { ActiveDataset, HeapTraceEvent, InspectorLiveState, TopKResponse } from "../types";

interface Props {
  dataset: ActiveDataset;
  minLength: number;
  onChangeMinLength: (l: number) => void;
  onUpdateInspector: (state: InspectorLiveState) => void;
}

const EVENT_LABELS: Record<string, string> = {
  INCOMING: "Incoming Match from PBWT",
  INSERT: "Insert into Next Free Heap Slot",
  SIFT_UP_SWAP: "Sift-Up Swap with Parent",
  ROOT_COMPARE: "Compare Incoming with Root (index 0)",
  ROOT_REPLACE: "Replace Root with Stronger Match",
  SIFT_DOWN_SWAP: "Sift-Down Swap with Smaller Child",
  REJECT: "Reject Weaker Match (Root Remains Stronger)",
  FINAL_POP: "Final Descending Emit (Reverse Sorted Order)"
};

export function TopKHeapPage({
  dataset,
  minLength,
  onChangeMinLength,
  onUpdateInspector
}: Props) {
  const [k, setK] = useState<number>(3);
  const [data, setData] = useState<TopKResponse | null>(null);
  const [eventIdx, setEventIdx] = useState<number>(0);
  const [selectedHeapIndex, setSelectedHeapIndex] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speedMs, setSpeedMs] = useState<number>(750);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    setPlaying(false);
    api
      .topK({ panelText: dataset.panelText, minLength, k, maxEvents: 500 }, ac.signal)
      .then((res) => {
        setData(res);
        setEventIdx(0);
        setSelectedHeapIndex(0);
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => setLoading(false));
    return () => ac.abort();
  }, [dataset.panelText, minLength, k]);

  const events = data?.events ?? [];
  const activeEvent: HeapTraceEvent | null = events[eventIdx] ?? null;

  useEffect(() => {
    if (!playing || events.length === 0) return;
    const t = setInterval(() => {
      setEventIdx((prev) => {
        if (prev + 1 >= events.length) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);
    return () => clearInterval(t);
  }, [playing, speedMs, events.length]);

  useEffect(() => {
    if (!data || !activeEvent) return;
    const sel = activeEvent.snapshot[selectedHeapIndex];
    const parentIdx = selectedHeapIndex > 0 ? Math.floor((selectedHeapIndex - 1) / 2) : null;
    const leftChild = 2 * selectedHeapIndex + 1 < activeEvent.count ? 2 * selectedHeapIndex + 1 : null;
    const rightChild = 2 * selectedHeapIndex + 2 < activeEvent.count ? 2 * selectedHeapIndex + 2 : null;
    onUpdateInspector({
      structName: "MatchHeap",
      currentOperation: `${activeEvent.type} (#${activeEvent.seq + 1}/${events.length})`,
      values: {
        count: activeEvent.count,
        capacity: activeEvent.capacity,
        limit_K: activeEvent.limit,
        selectedIndex: selectedHeapIndex,
        parentIndex: parentIdx ?? "none (root)",
        children: `${leftChild ?? "—"}, ${rightChild ?? "—"}`,
        selectedNode: sel ? `(${sel.rowA},${sel.rowB}) [${sel.start},${sel.end}) len=${sel.length}` : "empty",
        totalStreamed: data.totalStreamedMatches
      }
    });
  }, [data, activeEvent, selectedHeapIndex, events.length, onUpdateInspector]);

  const treeNodes = activeEvent?.snapshot.slice(0, 31) ?? [];
  const maxLevel = treeNodes.length > 0 ? Math.floor(Math.log2(treeNodes.length)) : 0;
  const svgWidth = Math.max(520, Math.pow(2, maxLevel) * 76);
  const svgHeight = Math.max(180, (maxLevel + 1) * 72 + 24);

  function nodeCoords(idx: number) {
    const level = Math.floor(Math.log2(idx + 1));
    const levelStart = Math.pow(2, level) - 1;
    const posInLevel = idx - levelStart;
    const countInLevel = Math.pow(2, level);
    const x = ((posInLevel + 0.5) / countInLevel) * svgWidth;
    const y = 34 + level * 68;
    return { x, y };
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Controls */}
      <div className="panel-card" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Min Length (L)</span>
          <input
            type="number"
            min={1}
            className="input-field mono"
            style={{ width: 80 }}
            value={minLength}
            onChange={(e) => onChangeMinLength(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>

        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Retained Top K</span>
          <input
            type="number"
            min={1}
            max={100}
            className="input-field mono"
            style={{ width: 80 }}
            value={k}
            onChange={(e) => setK(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
          />
        </label>

        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={events.length === 0}
            onClick={() => setPlaying((p) => !p)}
          >
            {playing ? <Pause size={13} /> : <Play size={13} />}
            <span>{playing ? "Pause" : "Play"}</span>
          </button>
          <button
            type="button"
            className="btn"
            disabled={eventIdx === 0}
            onClick={() => setEventIdx((i) => Math.max(0, i - 1))}
          >
            <SkipBack size={13} />
          </button>
          <button
            type="button"
            className="btn"
            disabled={eventIdx + 1 >= events.length}
            onClick={() => setEventIdx((i) => Math.min(events.length - 1, i + 1))}
          >
            <SkipForward size={13} />
          </button>
          <button
            type="button"
            className="btn"
            disabled={events.length === 0}
            onClick={() => {
              setPlaying(false);
              setEventIdx(0);
            }}
          >
            <RotateCcw size={13} />
          </button>
          <button
            type="button"
            className="btn"
            disabled={events.length === 0}
            onClick={() => {
              setPlaying(false);
              setEventIdx(Math.max(0, events.length - 1));
            }}
          >
            <FastForward size={13} />
            <span>Final</span>
          </button>
        </div>

        <label className="control-group">
          <span>Speed:</span>
          <select
            className="select-field"
            value={speedMs}
            onChange={(e) => setSpeedMs(Number(e.target.value))}
          >
            <option value={1400}>0.5x</option>
            <option value={750}>1x</option>
            <option value={350}>2x</option>
            <option value={150}>4x</option>
          </select>
        </label>

        {data && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 8, flexWrap: "wrap" }}>
            <span className="tag">Streamed: {data.totalStreamedMatches}</span>
            <span className="tag amber">
              Event {events.length > 0 ? eventIdx + 1 : 0}/{events.length}
            </span>
          </div>
        )}
      </div>

      {error && <div className="notice err">{error}</div>}
      {loading && <div className="notice">Tracing genuine MatchHeap operations in C…</div>}

      {activeEvent && (
        <>
          {/* Current Event Banner */}
          <div className="panel-card" style={{ padding: "10px 14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <span
                  className={`tag ${
                    activeEvent.type === "REJECT"
                      ? "rose"
                      : activeEvent.type === "ROOT_REPLACE" || activeEvent.type === "INSERT"
                      ? "emerald"
                      : "amber"
                  }`}
                >
                  {activeEvent.type}
                </span>
                <span style={{ fontSize: 13, fontWeight: 600 }}>
                  {EVENT_LABELS[activeEvent.type] ?? activeEvent.type}
                </span>
                <span className="mono tag">
                  Candidate: ({activeEvent.incoming.rowA}, {activeEvent.incoming.rowB}) [
                  {activeEvent.incoming.start}, {activeEvent.incoming.end}) len=
                  {activeEvent.incoming.length}
                </span>
              </div>

              <div className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                count={activeEvent.count} · capacity={activeEvent.capacity} · limit(K)={activeEvent.limit}
              </div>
            </div>
          </div>

          {/* Synchronized Tree + Contiguous Array Representation */}
          <div className="grid-2">
            <div className="panel-card">
              <div className="panel-card-header">
                <h3 className="panel-card-title">1. Binary Tree Representation (MatchHeap)</h3>
                <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                  Root index 0 = weakest retained match
                </span>
              </div>

              <div className="scroll-box" style={{ padding: 10 }}>
                {treeNodes.length > 0 ? (
                  <svg width={svgWidth} height={svgHeight} viewBox={`0 0 ${svgWidth} ${svgHeight}`}>
                    {treeNodes.map((_, idx) => {
                      if (idx === 0) return null;
                      const pIdx = Math.floor((idx - 1) / 2);
                      const c = nodeCoords(idx);
                      const p = nodeCoords(pIdx);
                      const isSwapEdge =
                        (activeEvent.type === "SIFT_UP_SWAP" ||
                          activeEvent.type === "SIFT_DOWN_SWAP") &&
                        ((activeEvent.indexA === idx && activeEvent.indexB === pIdx) ||
                          (activeEvent.indexB === idx && activeEvent.indexA === pIdx));
                      return (
                        <line
                          key={`e-${idx}`}
                          x1={p.x}
                          y1={p.y}
                          x2={c.x}
                          y2={c.y}
                          stroke={isSwapEdge ? "#f59e0b" : "#334663"}
                          strokeWidth={isSwapEdge ? 2.4 : 1.3}
                        />
                      );
                    })}

                    {treeNodes.map((m, idx) => {
                      const { x, y } = nodeCoords(idx);
                      const isHighlighted =
                        idx === activeEvent.indexA ||
                        ((activeEvent.type === "SIFT_UP_SWAP" ||
                          activeEvent.type === "SIFT_DOWN_SWAP") &&
                          idx === activeEvent.indexB);
                      const isSelected = idx === selectedHeapIndex;
                      return (
                        <g
                          key={`n-${idx}`}
                          style={{ cursor: "pointer" }}
                          onClick={() => setSelectedHeapIndex(idx)}
                        >
                          <circle
                            cx={x}
                            cy={y}
                            r={24}
                            fill={
                              isHighlighted
                                ? "rgba(245, 158, 11, 0.22)"
                                : isSelected
                                ? "rgba(20, 184, 166, 0.2)"
                                : "#111824"
                            }
                            stroke={
                              isHighlighted ? "#f59e0b" : isSelected ? "#14b8a6" : "#334663"
                            }
                            strokeWidth={isHighlighted || isSelected ? 2 : 1.3}
                          />
                          <text
                            x={x}
                            y={y - 5}
                            textAnchor="middle"
                            fill="#5eead4"
                            fontSize="11"
                            fontWeight="700"
                            fontFamily="monospace"
                          >
                            len={m.length}
                          </text>
                          <text
                            x={x}
                            y={y + 8}
                            textAnchor="middle"
                            fill="#94a3b8"
                            fontSize="9.5"
                            fontFamily="monospace"
                          >
                            ({m.rowA},{m.rowB}) [{m.start},{m.end})
                          </text>
                          <text
                            x={x}
                            y={y + 34}
                            textAnchor="middle"
                            fill="#64748b"
                            fontSize="9"
                            fontFamily="monospace"
                          >
                            [{idx}]
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                ) : (
                  <div className="notice">Heap is empty at this step.</div>
                )}
              </div>
              {activeEvent.count > 31 && (
                <div className="notice warn" style={{ marginTop: 8 }}>
                  Tree SVG displays first 31 nodes (5 levels); full array is shown on the right.
                </div>
              )}
            </div>

            <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="panel-card-header" style={{ marginBottom: 0 }}>
                <h3 className="panel-card-title">2. Contiguous Array &amp; Final Sorted Top-K</h3>
              </div>

              <div className="kpi-label">
                heap-&gt;matches[0..{Math.max(0, activeEvent.limit - 1)}] (click element to sync tree)
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {Array.from({ length: Math.min(activeEvent.limit, 32) }, (_, idx) => {
                  const m = activeEvent.snapshot[idx];
                  const isSel = idx === selectedHeapIndex;
                  const isEvTarget =
                    idx === activeEvent.indexA ||
                    ((activeEvent.type === "SIFT_UP_SWAP" ||
                      activeEvent.type === "SIFT_DOWN_SWAP") &&
                      idx === activeEvent.indexB);
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedHeapIndex(idx)}
                      style={{
                        padding: "6px 8px",
                        borderRadius: 5,
                        cursor: "pointer",
                        textAlign: "left",
                        background: isEvTarget
                          ? "var(--amber-dim)"
                          : isSel
                          ? "var(--teal-dim)"
                          : "var(--bg-inset)",
                        border: `1px solid ${
                          isEvTarget ? "#f59e0b" : isSel ? "#14b8a6" : "var(--border)"
                        }`
                      }}
                    >
                      <div className="mono" style={{ fontSize: 10, color: "var(--text-muted)" }}>
                        idx {idx} (p={idx > 0 ? Math.floor((idx - 1) / 2) : "—"})
                      </div>
                      {m ? (
                        <div className="mono" style={{ fontSize: 11, color: "var(--text-primary)" }}>
                          L{m.length} ({m.rowA},{m.rowB}) [{m.start},{m.end})
                        </div>
                      ) : (
                        <div className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          [free slot]
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="notice info">
                <strong>Why a Min-Heap?</strong> Retaining the top K longest matches requires evicting
                the <em>weakest</em> candidate among the K kept so far. A min-heap keeps that weakest
                match at index 0 for O(1) comparison and O(log K) replacement, using O(K) space. Ties
                favor smaller <span className="mono">(row_a, row_b, start)</span>.
              </div>

              <div className="kpi-label">Final Sorted Top-K Output (qsort + reverse emit)</div>
              <div className="scroll-box" style={{ maxHeight: 190 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Row A</th>
                      <th>Row B</th>
                      <th>Interval</th>
                      <th>Length</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data && data.results.length > 0 ? (
                      data.results.map((m, i) => (
                        <tr key={i}>
                          <td className="mono">{i + 1}</td>
                          <td className="mono">{m.rowA}</td>
                          <td className="mono">{m.rowB}</td>
                          <td className="mono">
                            [{m.start}, {m.end})
                          </td>
                          <td className="mono" style={{ color: "#5eead4", fontWeight: 700 }}>
                            {m.length}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={5} style={{ color: "var(--text-muted)" }}>
                          No qualifying matches ≥ L={minLength}.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

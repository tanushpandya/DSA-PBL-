import { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  FastForward,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward
} from "lucide-react";
import { api } from "../api";
import type { ActiveDataset, InspectorLiveState, PbwtTraceResponse } from "../types";

interface Props {
  dataset: ActiveDataset;
  onUpdateInspector: (state: InspectorLiveState) => void;
}

export function PbwtArraysPage({ dataset, onUpdateInspector }: Props) {
  const [windowStart, setWindowStart] = useState<number>(0);
  const [windowEnd, setWindowEnd] = useState<number>(Math.min(dataset.siteCount, 64));
  const [trace, setTrace] = useState<PbwtTraceResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const [stepIdx, setStepIdx] = useState<number>(0);
  const [rankCursor, setRankCursor] = useState<number | null>(null);
  const [microStepMode, setMicroStepMode] = useState<boolean>(false);
  const [playing, setPlaying] = useState<boolean>(false);
  const [speedMs, setSpeedMs] = useState<number>(900);

  /* Reset window when active dataset changes */
  useEffect(() => {
    setWindowStart(0);
    setWindowEnd(Math.min(dataset.siteCount, 64));
    setStepIdx(0);
    setRankCursor(null);
    setPlaying(false);
  }, [dataset.revision, dataset.siteCount]);

  useEffect(() => {
    if (dataset.rowCount > 128) {
      setTrace(null);
      setError(
        `Visualization trace is bounded to M <= 128 haplotypes (current panel has ${dataset.rowCount}). Use Match Explorer or Benchmarks for high-performance execution.`
      );
      return;
    }

    const ac = new AbortController();
    setLoading(true);
    setError(null);
    api
      .pbwtTrace({ panelText: dataset.panelText, windowStart, windowEnd }, ac.signal)
      .then((res) => {
        setTrace(res);
        setStepIdx(0);
        setRankCursor(null);
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => setLoading(false));

    return () => ac.abort();
  }, [dataset.panelText, dataset.rowCount, windowStart, windowEnd]);

  const frames = trace?.frames ?? [];
  const frame = frames[stepIdx] ?? null;

  /* Auto-playback timer */
  useEffect(() => {
    if (!playing || frames.length === 0) return;
    const timer = setInterval(() => {
      if (!microStepMode || !frame) {
        setStepIdx((prev) => {
          if (prev + 1 >= frames.length) {
            setPlaying(false);
            return prev;
          }
          return prev + 1;
        });
      } else {
        setRankCursor((prev) => {
          if (prev === null) return 0;
          if (prev + 1 < frame.events.length) return prev + 1;
          setStepIdx((s) => {
            if (s + 1 >= frames.length) {
              setPlaying(false);
              return s;
            }
            return s + 1;
          });
          return null;
        });
      }
    }, speedMs);
    return () => clearInterval(timer);
  }, [playing, speedMs, frames.length, microStepMode, frame]);

  /* Push live state to Data Structure Inspector */
  useEffect(() => {
    if (!frame || !trace) return;
    const activeEvent =
      rankCursor !== null ? frame.events[rankCursor] : frame.events[frame.events.length - 1];
    onUpdateInspector({
      structName: "PbwtColumn",
      currentOperation: `pbwt_step(site=${frame.site}, rows=${trace.rowCount}) -> prefix [0..${frame.prefixEnd})`,
      values: {
        site: frame.site,
        "current.order": `[${frame.orderBefore.join(", ")}]`,
        "current.divergence": `[${frame.divBefore.join(", ")}]`,
        "next.order": `[${frame.orderAfter.join(", ")}]`,
        "next.divergence": `[${frame.divAfter.join(", ")}]`,
        "running p (0s), q (1s)": activeEvent
          ? `p=${activeEvent.runningP}, q=${activeEvent.runningQ}`
          : "—",
        "auxiliary memory": `${trace.totalAuxiliaryBytes} bytes (4 × ${trace.rowCount} × ${trace.sizeOfSizeT}B)`
      }
    });
  }, [frame, rankCursor, trace, onUpdateInspector]);

  function handleNext() {
    if (!frame) return;
    if (microStepMode) {
      if (rankCursor === null) {
        setRankCursor(0);
      } else if (rankCursor + 1 < frame.events.length) {
        setRankCursor(rankCursor + 1);
      } else if (stepIdx + 1 < frames.length) {
        setStepIdx(stepIdx + 1);
        setRankCursor(null);
      }
    } else if (stepIdx + 1 < frames.length) {
      setStepIdx(stepIdx + 1);
      setRankCursor(null);
    }
  }

  function handlePrev() {
    if (microStepMode && rankCursor !== null && rankCursor > 0) {
      setRankCursor(rankCursor - 1);
      return;
    }
    if (stepIdx > 0) {
      setStepIdx(stepIdx - 1);
      setRankCursor(null);
    }
  }

  const visibleRowCount = trace ? Math.min(trace.rowCount, 24) : 0;
  const visibleEvents = frame
    ? rankCursor !== null
      ? frame.events.slice(0, rankCursor + 1)
      : frame.events
    : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Controls Bar */}
      <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!frame}
              onClick={() => setPlaying((p) => !p)}
            >
              {playing ? <Pause size={13} /> : <Play size={13} />}
              <span>{playing ? "Pause" : "Play"}</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={!frame || (stepIdx === 0 && (rankCursor === null || rankCursor === 0))}
              onClick={handlePrev}
            >
              <SkipBack size={13} />
              <span>Prev</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={
                !frame ||
                (stepIdx >= frames.length - 1 &&
                  (!microStepMode || rankCursor === frame.events.length - 1))
              }
              onClick={handleNext}
            >
              <span>Next</span>
              <SkipForward size={13} />
            </button>
            <button
              type="button"
              className="btn"
              disabled={!frame}
              onClick={() => {
                setPlaying(false);
                setStepIdx(0);
                setRankCursor(null);
              }}
            >
              <RotateCcw size={13} />
              <span>Restart</span>
            </button>
            <button
              type="button"
              className="btn"
              disabled={!frame}
              onClick={() => {
                setPlaying(false);
                setStepIdx(Math.max(0, frames.length - 1));
                setRankCursor(null);
              }}
            >
              <FastForward size={13} />
              <span>Final State</span>
            </button>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <label className="control-group">
              <input
                type="checkbox"
                checked={microStepMode}
                onChange={(e) => {
                  setMicroStepMode(e.target.checked);
                  setRankCursor(null);
                }}
              />
              <span>Rank-by-rank micro-steps</span>
            </label>

            <label className="control-group">
              <span>Speed:</span>
              <select
                className="select-field"
                value={speedMs}
                onChange={(e) => setSpeedMs(Number(e.target.value))}
              >
                <option value={1600}>0.5x</option>
                <option value={900}>1x</option>
                <option value={450}>2x</option>
                <option value={200}>4x</option>
              </select>
            </label>

            {frames.length > 0 && (
              <label className="control-group">
                <span>Marker:</span>
                <select
                  className="select-field mono"
                  value={stepIdx}
                  onChange={(e) => {
                    setPlaying(false);
                    setStepIdx(Number(e.target.value));
                    setRankCursor(null);
                  }}
                >
                  {frames.map((f, idx) => (
                    <option key={f.site} value={idx}>
                      site {f.site} (k={f.prefixEnd})
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>

        {/* Bounded Window selector when N > 64 */}
        {dataset.siteCount > 64 && (
          <div className="notice info" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span>
              Panel has {dataset.siteCount} markers. Visualization window (max 64 sites; C advances
              exact state from site 0 to windowStart):
            </span>
            <label className="control-group">
              <span>Start:</span>
              <input
                type="number"
                className="input-field mono"
                style={{ width: 70 }}
                min={0}
                max={Math.max(0, dataset.siteCount - 1)}
                value={windowStart}
                onChange={(e) => {
                  const s = Math.max(0, Math.min(dataset.siteCount - 1, Number(e.target.value) || 0));
                  setWindowStart(s);
                  setWindowEnd(Math.min(dataset.siteCount, s + 64));
                }}
              />
            </label>
            <span className="mono">
              [{windowStart}, {windowEnd})
            </span>
          </div>
        )}
      </div>

      {error && <div className="notice err">{error}</div>}
      {loading && <div className="notice">Tracing PBWT states in C backend…</div>}

      {trace && frame && (
        <>
          {/* Memory Reuse Architecture Banner */}
          <div className="panel-card" style={{ padding: "10px 14px" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 10 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <ArrowLeftRight size={15} color="#14b8a6" />
                <span style={{ fontSize: 12 }}>
                  <strong>O(M) Reusable Storage:</strong> 4 preallocated{" "}
                  <span className="mono">size_t</span> buffers ({trace.totalAuxiliaryBytes} bytes total)
                  — <span className="mono">current</span> and <span className="mono">next</span>{" "}
                  pointers swap after marker <span className="mono">{frame.site}</span>.
                </span>
              </div>
              <span className="tag amber">
                Processing Marker {frame.site} (Prefix End k = {frame.prefixEnd})
              </span>
            </div>
          </div>

          {/* 3-Column PBWT Transformation Pipeline */}
          <div style={{ display: "grid", gridTemplateColumns: "1.15fr 1.1fr 1.15fr", gap: 12 }}>
            {/* Column 1: Original Matrix (Unchanged) & Current State */}
            <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="panel-card-title">1. Original Panel &amp; Current State (Before site {frame.site})</div>

              {dataset.allelesIncluded && (
                <div className="scroll-box" style={{ padding: 8 }}>
                  <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
                    {Array.from({ length: visibleRowCount }, (_, r) => (
                      <div key={r} style={{ display: "flex", alignItems: "center", gap: 3 }}>
                        <span className="mono" style={{ width: 34, fontSize: 10, color: "var(--text-muted)" }}>
                          r{r}
                        </span>
                        {Array.from({ length: Math.min(dataset.siteCount, 16) }, (_, s) => {
                          const bit = dataset.alleles[s * dataset.rowCount + r];
                          const isCol = s === frame.site;
                          return (
                            <span
                              key={s}
                              className={`bit-cell ${bit === 0 ? "bit-0" : "bit-1"} ${
                                isCol ? "bit-col-active" : ""
                              }`}
                              style={{ width: 19, height: 19, fontSize: 11 }}
                            >
                              {bit}
                            </span>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="kpi-label">Current Order &amp; Divergence Arrays</div>
              <div className="scroll-box" style={{ maxHeight: 280 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>current.order</th>
                      <th>current.div</th>
                      <th>Bit@{frame.site}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {frame.orderBefore.slice(0, visibleRowCount).map((rowId, rank) => {
                      const bit = frame.columnAlleles[rowId];
                      const isActiveMicro = rankCursor === rank;
                      return (
                        <tr
                          key={rank}
                          className={isActiveMicro ? "selected-row" : undefined}
                        >
                          <td className="mono">{rank}</td>
                          <td className="mono" style={{ fontWeight: 700 }}>
                            row {rowId}
                          </td>
                          <td className="mono">
                            {rank === 0 ? (
                              <span className="tag" title="Boundary sentinel stored as 0">
                                0 (sentinel)
                              </span>
                            ) : (
                              frame.divBefore[rank]
                            )}
                          </td>
                          <td>
                            <span className={`bit-cell ${bit === 0 ? "bit-0" : "bit-1"}`}>{bit}</span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Column 2: Stable Binary Partition & Running Divergence */}
            <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="panel-card-title">2. Stable Partition (0s before 1s) &amp; Running Max</div>

              <div className="panel-card" style={{ background: "var(--bg-inset)", padding: 10 }}>
                <div className="kpi-label" style={{ color: "#7dd3fc", marginBottom: 6 }}>
                  Zero-Valued Partition (allele == 0, order preserved)
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {frame.zeroPartition.length > 0 ? (
                    frame.zeroPartition.map((r, i) => (
                      <span key={i} className="tag" style={{ color: "#7dd3fc", borderColor: "#0284c7" }}>
                        row {r}
                      </span>
                    ))
                  ) : (
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Empty</span>
                  )}
                </div>
              </div>

              <div className="panel-card" style={{ background: "var(--bg-inset)", padding: 10 }}>
                <div className="kpi-label" style={{ color: "#5eead4", marginBottom: 6 }}>
                  One-Valued Partition (allele == 1, order preserved)
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
                  {frame.onePartition.length > 0 ? (
                    frame.onePartition.map((r, i) => (
                      <span key={i} className="tag teal">
                        row {r}
                      </span>
                    ))
                  ) : (
                    <span style={{ fontSize: 11, color: "var(--text-muted)" }}>Empty</span>
                  )}
                </div>
              </div>

              <div className="kpi-label">Instrument Log from C pbwt_step()</div>
              <div className="scroll-box" style={{ maxHeight: 240 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Rank→Row</th>
                      <th>Bit</th>
                      <th>Target</th>
                      <th>New Div</th>
                      <th>p / q</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleEvents.slice(0, 24).map((ev) => (
                      <tr key={ev.rank} className={rankCursor === ev.rank ? "selected-row" : undefined}>
                        <td className="mono">
                          r{ev.rank}→{ev.row}
                        </td>
                        <td className="mono">{ev.allele}</td>
                        <td className="mono" style={{ color: "#fcd34d" }}>
                          next[{ev.targetRank}]
                        </td>
                        <td className="mono">{ev.newDivergence}</td>
                        <td className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {ev.runningP}/{ev.runningQ}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Column 3: Next Arrays & Reordered Haplotypes */}
            <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="panel-card-title">
                3. Next Arrays &amp; Reordered Haplotypes (After site {frame.site})
              </div>

              <div className="scroll-box" style={{ maxHeight: 360 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>New Rank</th>
                      <th>next.order</th>
                      <th>next.div</th>
                      <th>Prefix [0..{frame.prefixEnd})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {frame.orderAfter.slice(0, visibleRowCount).map((rowId, rank) => {
                      const prefixStr =
                        dataset.rowsPreview[rowId]?.slice(0, Math.min(frame.prefixEnd, 14)) ?? "";
                      const wasWrittenInMicro =
                        rankCursor === null ||
                        visibleEvents.some((e) => e.targetRank === rank);
                      return (
                        <tr key={rank}>
                          <td className="mono">{rank}</td>
                          <td className="mono" style={{ fontWeight: 700, color: "#5eead4" }}>
                            {wasWrittenInMicro ? `row ${rowId}` : "—"}
                          </td>
                          <td className="mono" style={{ color: "#fcd34d" }}>
                            {!wasWrittenInMicro
                              ? "—"
                              : rank === 0
                              ? "0*"
                              : frame.divAfter[rank]}
                          </td>
                          <td className="mono" style={{ letterSpacing: "0.08em" }}>
                            {prefixStr}
                            {frame.prefixEnd > 14 ? "…" : ""}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="notice">
                <strong>Note:</strong> Index 0 of <span className="mono">divergence[]</span> is a
                boundary sentinel (stored as <span className="mono">0</span> in memory because rank 0 has
                no predecessor). For <span className="mono">rank &gt; 0</span>, shared suffix length ={" "}
                <span className="mono">
                  {frame.prefixEnd} - next.div[rank]
                </span>
                .
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

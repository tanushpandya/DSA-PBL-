import { useEffect, useState } from "react";
import { Crosshair, Info } from "lucide-react";
import { api } from "../api";
import type { ActiveDataset, InspectorLiveState, NearestResponse } from "../types";

interface Props {
  dataset: ActiveDataset;
  minLength: number;
  onChangeMinLength: (l: number) => void;
  onUpdateInspector: (state: InspectorLiveState) => void;
}

export function NearestMatchPage({
  dataset,
  minLength,
  onChangeMinLength,
  onUpdateInspector
}: Props) {
  const [targetRow, setTargetRow] = useState<number>(Math.min(2, Math.max(0, dataset.rowCount - 1)));
  const [data, setData] = useState<NearestResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setTargetRow((prev) => Math.min(prev, Math.max(0, dataset.rowCount - 1)));
  }, [dataset.revision, dataset.rowCount]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);
    api
      .nearest({ panelText: dataset.panelText, row: targetRow, minLength }, ac.signal)
      .then((res) => setData(res))
      .catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => setLoading(false));
    return () => ac.abort();
  }, [dataset.panelText, targetRow, minLength]);

  useEffect(() => {
    if (!data) return;
    onUpdateInspector({
      structName: "NearestMatch",
      currentOperation: `pbwt_find_matches -> keep_nearest(row=${data.row}, L=${data.minLength})`,
      values: {
        targetRow: data.row,
        qualifyingMatchesSeen: data.totalQualifyingForRow,
        bestPartner: data.partnerRow ?? "none",
        bestInterval: data.bestMatch ? `[${data.bestMatch.start}, ${data.bestMatch.end})` : "none",
        bestLength: data.bestMatch ? data.bestMatch.length : 0,
        auxiliarySpace: "O(1) — single NearestMatch struct"
      }
    });
  }, [data, onUpdateInspector]);

  const best = data?.bestMatch ?? null;
  const partnerRow = data?.partnerRow ?? null;
  const seqTarget = dataset.rowsPreview[targetRow];
  const seqPartner = partnerRow !== null ? dataset.rowsPreview[partnerRow] : undefined;
  const wStart = best ? Math.max(0, best.start - 4) : 0;
  const wEnd = best ? Math.min(dataset.siteCount, best.end + 4) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Controls & Clarification */}
      <div className="panel-card" style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "flex-end" }}>
        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Target Haplotype Row (0..{Math.max(0, dataset.rowCount - 1)})</span>
          <input
            type="number"
            min={0}
            max={Math.max(0, dataset.rowCount - 1)}
            className="input-field mono"
            style={{ width: 110 }}
            value={targetRow}
            onChange={(e) =>
              setTargetRow(Math.max(0, Math.min(dataset.rowCount - 1, Number(e.target.value) || 0)))
            }
          />
        </label>

        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Min Match Length (L)</span>
          <input
            type="number"
            min={1}
            max={Math.max(1, dataset.siteCount)}
            className="input-field mono"
            style={{ width: 100 }}
            value={minLength}
            onChange={(e) => onChangeMinLength(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>

        <div className="notice info" style={{ flex: 1, minWidth: 280 }}>
          <Info size={13} style={{ verticalAlign: "middle", marginRight: 6 }} />
          <strong>Technical Note:</strong> Nearest-match identification uses{" "}
          <span className="mono">O(1)</span> callback-based best-record tracking (
          <span className="mono">keep_nearest()</span> in <span className="mono">src/main.c</span>).
          It does <strong>not</strong> use the binary min-heap, k-NN, edit distance, or machine
          learning; “nearest” means the longest continuous exact match ≥ L.
        </div>
      </div>

      {error && <div className="notice err">{error}</div>}
      {loading && <div className="notice">Scanning matches via C callback…</div>}

      {data && (
        <div className="grid-2">
          {/* Best Match Result & Alignment */}
          <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <h3 className="panel-card-title">
              <Crosshair size={15} color="#14b8a6" />
              <span>Nearest Matching Partner for Row {data.row}</span>
            </h3>

            {best && partnerRow !== null ? (
              <>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                  <div className="kpi-box">
                    <div className="kpi-label">Selected Row</div>
                    <div className="kpi-value">{data.row}</div>
                  </div>
                  <div className="kpi-box">
                    <div className="kpi-label">Nearest Partner</div>
                    <div className="kpi-value" style={{ color: "#5eead4" }}>
                      row {partnerRow}
                    </div>
                  </div>
                  <div className="kpi-box">
                    <div className="kpi-label">Interval</div>
                    <div className="kpi-value" style={{ fontSize: 15 }}>
                      [{best.start}, {best.end})
                    </div>
                  </div>
                  <div className="kpi-box">
                    <div className="kpi-label">Length</div>
                    <div className="kpi-value" style={{ color: "#fcd34d" }}>
                      {best.length}
                    </div>
                  </div>
                </div>

                {seqTarget && seqPartner ? (
                  <div className="scroll-box" style={{ padding: 12 }}>
                    <div style={{ display: "flex", gap: 3, alignItems: "center", marginBottom: 4 }}>
                      <span className="mono" style={{ width: 54, fontSize: 10, color: "var(--text-muted)" }}>
                        site
                      </span>
                      {Array.from({ length: wEnd - wStart }, (_, i) => wStart + i).map((s) => (
                        <span
                          key={s}
                          className="mono"
                          style={{
                            width: 22,
                            textAlign: "center",
                            fontSize: 10,
                            color: s >= best.start && s < best.end ? "#6ee7b7" : "var(--text-muted)"
                          }}
                        >
                          {s}
                        </span>
                      ))}
                    </div>

                    {[
                      { label: `row ${data.row}`, seq: seqTarget },
                      { label: `row ${partnerRow}`, seq: seqPartner }
                    ].map((r) => (
                      <div key={r.label} style={{ display: "flex", gap: 3, alignItems: "center", marginBottom: 4 }}>
                        <span className="mono" style={{ width: 54, fontSize: 11 }}>
                          {r.label}
                        </span>
                        {Array.from({ length: wEnd - wStart }, (_, i) => wStart + i).map((s) => {
                          const inMatch = s >= best.start && s < best.end;
                          const isEdge = s === best.start - 1 || s === best.end;
                          return (
                            <span
                              key={s}
                              className={`bit-cell ${
                                inMatch ? "bit-match" : isEdge ? "bit-mismatch" : "bit-0"
                              }`}
                            >
                              {r.seq[s]}
                            </span>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="notice">
                    Sequence preview unavailable beyond row 64; exact match coordinates returned by C.
                  </div>
                )}
              </>
            ) : (
              <div className="notice warn">
                No qualifying exact matches involving row {data.row} at L = {data.minLength}.
              </div>
            )}
          </div>

          {/* Callback Replacement Trace */}
          <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="panel-card-header" style={{ marginBottom: 0 }}>
              <h3 className="panel-card-title">Callback Best-Record Updates</h3>
              <span className="tag">Qualifying for row {data.row}: {data.totalQualifyingForRow}</span>
            </div>

            <div className="scroll-box" style={{ maxHeight: 340 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Streamed Match</th>
                    <th>Len</th>
                    <th>Decision</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {data.events.length > 0 ? (
                    data.events.map((ev) => (
                      <tr key={ev.seq} className={ev.isNewBest ? "selected-row" : undefined}>
                        <td className="mono">{ev.seq + 1}</td>
                        <td className="mono">
                          ({ev.match.rowA}, {ev.match.rowB}) [{ev.match.start}, {ev.match.end})
                        </td>
                        <td className="mono">{ev.match.length}</td>
                        <td>
                          <span className={`tag ${ev.isNewBest ? "emerald" : ""}`}>
                            {ev.isNewBest ? "NEW BEST" : "KEEP BEST"}
                          </span>
                        </td>
                        <td className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                          {ev.reason}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} style={{ color: "var(--text-muted)" }}>
                        No candidate matches reached keep_nearest() for row {data.row}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Filter, Search } from "lucide-react";
import { api } from "../api";
import type { ActiveDataset, InspectorLiveState, MatchesResponse, PbwtMatch } from "../types";

interface Props {
  dataset: ActiveDataset;
  minLength: number;
  onChangeMinLength: (l: number) => void;
  onUpdateInspector: (state: InspectorLiveState) => void;
}

export function MatchExplorerPage({
  dataset,
  minLength,
  onChangeMinLength,
  onUpdateInspector
}: Props) {
  const [algorithm, setAlgorithm] = useState<"pbwt" | "brute">("pbwt");
  const [rowFilterText, setRowFilterText] = useState<string>("");
  const [pairAText, setPairAText] = useState<string>("");
  const [pairBText, setPairBText] = useState<string>("");
  const [offset, setOffset] = useState<number>(0);
  const limit = 200;

  const [data, setData] = useState<MatchesResponse | null>(null);
  const [selectedMatch, setSelectedMatch] = useState<PbwtMatch | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setOffset(0);
    setSelectedMatch(null);
  }, [dataset.revision, minLength, algorithm, rowFilterText, pairAText, pairBText]);

  useEffect(() => {
    const ac = new AbortController();
    setLoading(true);
    setError(null);

    const hasRowFilter = rowFilterText.trim() !== "" && !Number.isNaN(Number(rowFilterText));
    const hasPairFilter =
      pairAText.trim() !== "" &&
      pairBText.trim() !== "" &&
      !Number.isNaN(Number(pairAText)) &&
      !Number.isNaN(Number(pairBText));

    api
      .findMatches(
        {
          panelText: dataset.panelText,
          minLength,
          algorithm,
          hasRowFilter,
          rowFilter: hasRowFilter ? Math.max(0, Number(rowFilterText)) : undefined,
          hasPairFilter,
          pairA: hasPairFilter ? Math.max(0, Number(pairAText)) : undefined,
          pairB: hasPairFilter ? Math.max(0, Number(pairBText)) : undefined,
          offset,
          limit
        },
        ac.signal
      )
      .then((res) => {
        setData(res);
        setSelectedMatch((prev) => prev ?? res.matches[0] ?? null);
      })
      .catch((err: Error) => {
        if (err.name !== "AbortError") setError(err.message);
      })
      .finally(() => setLoading(false));

    return () => ac.abort();
  }, [dataset.panelText, minLength, algorithm, rowFilterText, pairAText, pairBText, offset]);

  useEffect(() => {
    if (!data) return;
    onUpdateInspector({
      structName: "PbwtMatch",
      currentOperation: `${data.algorithm}_find_matches(L=${data.minLength}) streaming via PbwtMatchSink`,
      values: {
        totalUnfiltered: data.totalUnfiltered,
        totalFiltered: data.totalFiltered,
        pageWindow: `${data.offset}..${data.offset + data.matches.length}`,
        elapsedMs: `${data.elapsedMs.toFixed(4)} ms`,
        selected: selectedMatch
          ? `{${selectedMatch.rowA}, ${selectedMatch.rowB}, ${selectedMatch.start}, ${selectedMatch.end}}`
          : "none"
      }
    });
  }, [data, selectedMatch, onUpdateInspector]);

  const seqA = selectedMatch ? dataset.rowsPreview[selectedMatch.rowA] : undefined;
  const seqB = selectedMatch ? dataset.rowsPreview[selectedMatch.rowB] : undefined;
  const alignWindowStart = selectedMatch ? Math.max(0, selectedMatch.start - 4) : 0;
  const alignWindowEnd = selectedMatch
    ? Math.min(dataset.siteCount, selectedMatch.end + 4)
    : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Query Filter Bar */}
      <div className="panel-card" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Min Length (L)</span>
          <input
            type="number"
            min={1}
            max={Math.max(1, dataset.siteCount)}
            className="input-field mono"
            style={{ width: 85 }}
            value={minLength}
            onChange={(e) => onChangeMinLength(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>

        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>C Matcher</span>
          <select
            className="select-field"
            value={algorithm}
            onChange={(e) => setAlgorithm(e.target.value as "pbwt" | "brute")}
          >
            <option value="pbwt">PBWT (pbwt_find_matches)</option>
            <option value="brute">Brute Force (brute_force_find_matches)</option>
          </select>
        </label>

        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Filter Row ID</span>
          <input
            type="number"
            min={0}
            max={Math.max(0, dataset.rowCount - 1)}
            placeholder="All"
            className="input-field mono"
            style={{ width: 85 }}
            value={rowFilterText}
            onChange={(e) => setRowFilterText(e.target.value)}
          />
        </label>

        <div className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Filter Pair (A, B)</span>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              type="number"
              min={0}
              placeholder="A"
              className="input-field mono"
              style={{ width: 65 }}
              value={pairAText}
              onChange={(e) => setPairAText(e.target.value)}
            />
            <input
              type="number"
              min={0}
              placeholder="B"
              className="input-field mono"
              style={{ width: 65 }}
              value={pairBText}
              onChange={(e) => setPairBText(e.target.value)}
            />
          </div>
        </div>

        <button
          type="button"
          className="btn"
          onClick={() => {
            setRowFilterText("");
            setPairAText("");
            setPairBText("");
          }}
        >
          <Filter size={13} />
          <span>Clear Filters</span>
        </button>

        {data && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
            <span className="tag teal">Total Unfiltered: {data.totalUnfiltered.toLocaleString()}</span>
            <span className="tag">Filtered: {data.totalFiltered.toLocaleString()}</span>
            <span className="tag amber">{data.elapsedMs.toFixed(3)} ms</span>
          </div>
        )}
      </div>

      {error && <div className="notice err">{error}</div>}

      {/* Callback Stream Sample */}
      {data && data.streamSample.length > 0 && (
        <div className="panel-card" style={{ padding: "10px 14px" }}>
          <div className="kpi-label" style={{ marginBottom: 6 }}>
            Callback Stream Preview (<span className="mono">PbwtMatchSink</span> first{" "}
            {data.streamSample.length} emissions in discovery order)
          </div>
          <div style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 4 }}>
            {data.streamSample.map((m, idx) => (
              <button
                key={idx}
                type="button"
                className="tag"
                style={{ cursor: "pointer", flexShrink: 0 }}
                onClick={() => setSelectedMatch(m)}
              >
                #{idx + 1}: ({m.rowA},{m.rowB}) [{m.start},{m.end})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Results Table + Selected Alignment Inspector */}
      <div className="grid-2">
        <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="panel-card-header" style={{ marginBottom: 0 }}>
            <h3 className="panel-card-title">
              <Search size={14} color="#14b8a6" />
              <span>Emitted PbwtMatch Records</span>
            </h3>
            {data && (
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                >
                  <ChevronLeft size={13} />
                </button>
                <span className="mono" style={{ fontSize: 11 }}>
                  {data.totalFiltered === 0
                    ? "0"
                    : `${offset + 1}-${offset + data.matches.length} of ${data.totalFiltered}`}
                </span>
                <button
                  type="button"
                  className="btn"
                  disabled={!data.truncated}
                  onClick={() => setOffset(offset + limit)}
                >
                  <ChevronRight size={13} />
                </button>
              </div>
            )}
          </div>

          {data?.truncated && (
            <div className="notice warn">
              Paginated view: showing {data.matches.length} of {data.totalFiltered.toLocaleString()}{" "}
              matching records to keep the DOM responsive.
            </div>
          )}

          <div className="scroll-box" style={{ maxHeight: 390 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Row A</th>
                  <th>Row B</th>
                  <th>Start</th>
                  <th>End (excl)</th>
                  <th>Length</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5}>Querying C matcher…</td>
                  </tr>
                ) : data && data.matches.length > 0 ? (
                  data.matches.map((m, idx) => {
                    const isSel =
                      selectedMatch &&
                      selectedMatch.rowA === m.rowA &&
                      selectedMatch.rowB === m.rowB &&
                      selectedMatch.start === m.start &&
                      selectedMatch.end === m.end;
                    return (
                      <tr
                        key={idx}
                        className={isSel ? "selected-row" : undefined}
                        style={{ cursor: "pointer" }}
                        onClick={() => setSelectedMatch(m)}
                      >
                        <td className="mono">{m.rowA}</td>
                        <td className="mono">{m.rowB}</td>
                        <td className="mono">{m.start}</td>
                        <td className="mono">{m.end}</td>
                        <td className="mono" style={{ color: "#5eead4", fontWeight: 700 }}>
                          {m.length}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={5} style={{ color: "var(--text-muted)" }}>
                      No maximal exact matches found for current filter / L={minLength}.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Match Alignment & Maximality Proof */}
        <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h3 className="panel-card-title">Selected Match Alignment &amp; Maximality Proof</h3>
          {selectedMatch ? (
            <>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span className="tag teal">
                  Pair: ({selectedMatch.rowA}, {selectedMatch.rowB})
                </span>
                <span className="tag">
                  Interval: [{selectedMatch.start}, {selectedMatch.end})
                </span>
                <span className="tag emerald">Length: {selectedMatch.length}</span>
              </div>

              {seqA && seqB ? (
                <div className="scroll-box" style={{ padding: 12 }}>
                  <div style={{ display: "flex", gap: 3, alignItems: "center", marginBottom: 4 }}>
                    <span className="mono" style={{ width: 52, fontSize: 10, color: "var(--text-muted)" }}>
                      site
                    </span>
                    {Array.from(
                      { length: Math.max(0, alignWindowEnd - alignWindowStart) },
                      (_, i) => alignWindowStart + i
                    ).map((s) => (
                      <span
                        key={s}
                        className="mono"
                        style={{
                          width: 22,
                          textAlign: "center",
                          fontSize: 10,
                          color:
                            s >= selectedMatch.start && s < selectedMatch.end
                              ? "#6ee7b7"
                              : "var(--text-muted)"
                        }}
                      >
                        {s}
                      </span>
                    ))}
                  </div>

                  {[
                    { id: selectedMatch.rowA, seq: seqA },
                    { id: selectedMatch.rowB, seq: seqB }
                  ].map((r) => (
                    <div key={r.id} style={{ display: "flex", gap: 3, alignItems: "center", marginBottom: 4 }}>
                      <span className="mono" style={{ width: 52, fontSize: 11 }}>
                        row {r.id}
                      </span>
                      {Array.from(
                        { length: Math.max(0, alignWindowEnd - alignWindowStart) },
                        (_, i) => alignWindowStart + i
                      ).map((s) => {
                        const bit = r.seq[s];
                        const inMatch = s >= selectedMatch.start && s < selectedMatch.end;
                        const isBoundaryMismatch =
                          s === selectedMatch.start - 1 || s === selectedMatch.end;
                        return (
                          <span
                            key={s}
                            className={`bit-cell ${
                              inMatch ? "bit-match" : isBoundaryMismatch ? "bit-mismatch" : "bit-0"
                            }`}
                          >
                            {bit}
                          </span>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="notice">
                  Row sequences not cached for rows &gt; 64; interval coordinates are verified by C.
                </div>
              )}

              <div className="notice ok">
                <div>
                  <strong>Left boundary (start = {selectedMatch.start}):</strong>{" "}
                  {selectedMatch.start === 0
                    ? "Reached panel start (column 0) — cannot extend left."
                    : seqA && seqB
                    ? `Mismatch at column ${selectedMatch.start - 1} (row ${selectedMatch.rowA}='${
                        seqA[selectedMatch.start - 1]
                      }' vs row ${selectedMatch.rowB}='${seqB[selectedMatch.start - 1]}').`
                    : `Alleles differ at column ${selectedMatch.start - 1}.`}
                </div>
                <div style={{ marginTop: 4 }}>
                  <strong>Right boundary (end = {selectedMatch.end}):</strong>{" "}
                  {selectedMatch.end === dataset.siteCount
                    ? `Reached panel end (N = ${dataset.siteCount}) — cannot extend right.`
                    : seqA && seqB
                    ? `Mismatch at column ${selectedMatch.end} (row ${selectedMatch.rowA}='${
                        seqA[selectedMatch.end]
                      }' vs row ${selectedMatch.rowB}='${seqB[selectedMatch.end]}').`
                    : `Alleles differ at column ${selectedMatch.end}.`}
                </div>
              </div>
            </>
          ) : (
            <div className="notice">Select a match record from the table to inspect alignment.</div>
          )}
        </div>
      </div>
    </div>
  );
}

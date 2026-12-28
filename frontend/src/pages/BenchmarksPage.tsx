import { useEffect, useState } from "react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { Activity, CheckCircle2, Play } from "lucide-react";
import { api } from "../api";
import type {
  ActiveDataset,
  BenchmarkResponse,
  HistoricalBenchmarkResponse,
  InspectorLiveState
} from "../types";

interface Props {
  dataset: ActiveDataset;
  minLength: number;
  onUpdateInspector: (state: InspectorLiveState) => void;
}

export function BenchmarksPage({ dataset, minLength, onUpdateInspector }: Props) {
  const [useActivePanel, setUseActivePanel] = useState<boolean>(false);
  const [rows, setRows] = useState<number>(500);
  const [sites, setSites] = useState<number>(64);
  const [benchL, setBenchL] = useState<number>(64);
  const [seed, setSeed] = useState<number>(2014);
  const [reps, setReps] = useState<number>(3);

  const [result, setResult] = useState<BenchmarkResponse | null>(null);
  const [historical, setHistorical] = useState<HistoricalBenchmarkResponse | null>(null);
  const [running, setRunning] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getHistoricalBenchmarks()
      .then(setHistorical)
      .catch(() => {});
  }, []);

  useEffect(() => {
    onUpdateInspector({
      structName: "MatchList",
      currentOperation: result
        ? `Measured PBWT vs Brute (${result.rows}×${result.sites}, L=${result.minLength})`
        : "Ready to execute C timing & verification harness",
      values: result
        ? {
            pbwtMedianMs: `${result.pbwtMedianMs.toFixed(4)} ms`,
            bruteMedianMs: result.bruteRan ? `${result.bruteMedianMs.toFixed(4)} ms` : "skipped",
            speedup: result.bruteRan ? `${result.speedup.toFixed(2)}x` : "—",
            matches: result.matchCount,
            verified: `${result.correctnessVerified} (${result.verificationMode})`,
            bruteComparisons: result.counters.bruteComparisons.toLocaleString(),
            pbwtOrderWrites: result.counters.pbwtOrderWrites.toLocaleString()
          }
        : {
            note: "Timings run purely inside C using clock_gettime(CLOCK_MONOTONIC)."
          }
    });
  }, [result, onUpdateInspector]);

  async function runBenchmark() {
    setRunning(true);
    setError(null);
    try {
      const res = await api.benchmark({
        usePanelText: useActivePanel,
        panelText: useActivePanel ? dataset.panelText : undefined,
        rows: useActivePanel ? undefined : rows,
        sites: useActivePanel ? undefined : sites,
        minLength: useActivePanel ? minLength : benchL,
        seed,
        ancestors: 8,
        mutationPercent: 2,
        repetitions: reps
      });
      setResult(res);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const chartData = result
    ? [
        { algorithm: "PBWT (median)", ms: Number(result.pbwtMedianMs.toFixed(4)) },
        ...(result.bruteRan
          ? [{ algorithm: "Brute Force (median)", ms: Number(result.bruteMedianMs.toFixed(4)) }]
          : [])
      ]
    : [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Supporting Disclaimer */}
      <div className="notice info">
        <strong>Supporting Benchmark Module:</strong> Core timings use{" "}
        <span className="mono">clock_gettime(CLOCK_MONOTONIC)</span> directly in C around{" "}
        <span className="mono">pbwt_find_matches()</span> and{" "}
        <span className="mono">brute_force_find_matches()</span>, excluding panel loading, HTTP
        latency, and browser rendering.
      </div>

      {/* Benchmark Configuration */}
      <div className="panel-card" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-end" }}>
        <label className="control-group" style={{ marginRight: 8 }}>
          <input
            type="checkbox"
            checked={useActivePanel}
            onChange={(e) => setUseActivePanel(e.target.checked)}
          />
          <span>
            Use active dataset ({dataset.rowCount}×{dataset.siteCount}, L={minLength})
          </span>
        </label>

        {!useActivePanel && (
          <>
            <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
              <span>Rows (M)</span>
              <input
                type="number"
                min={2}
                max={10000}
                className="input-field mono"
                style={{ width: 90 }}
                value={rows}
                onChange={(e) => setRows(Math.max(2, Number(e.target.value) || 2))}
              />
            </label>
            <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
              <span>Markers (N)</span>
              <input
                type="number"
                min={1}
                max={2048}
                className="input-field mono"
                style={{ width: 85 }}
                value={sites}
                onChange={(e) => setSites(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
              <span>Min Length (L)</span>
              <input
                type="number"
                min={1}
                className="input-field mono"
                style={{ width: 85 }}
                value={benchL}
                onChange={(e) => setBenchL(Math.max(1, Number(e.target.value) || 1))}
              />
            </label>
            <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
              <span>Seed</span>
              <input
                type="number"
                min={0}
                className="input-field mono"
                style={{ width: 85 }}
                value={seed}
                onChange={(e) => setSeed(Math.max(0, Number(e.target.value) || 0))}
              />
            </label>
          </>
        )}

        <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
          <span>Repetitions</span>
          <input
            type="number"
            min={1}
            max={10}
            className="input-field mono"
            style={{ width: 80 }}
            value={reps}
            onChange={(e) => setReps(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
          />
        </label>

        <button type="button" className="btn btn-primary" disabled={running} onClick={runBenchmark}>
          <Play size={13} />
          <span>{running ? "Running C Benchmark…" : "Run C Benchmark"}</span>
        </button>
      </div>

      {error && <div className="notice err">{error}</div>}

      {/* Measured Results */}
      {result && (
        <div className="grid-2">
          <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="panel-card-header" style={{ marginBottom: 0 }}>
              <h3 className="panel-card-title">
                <Activity size={14} color="#14b8a6" />
                <span>Measured Live C Execution ({result.rows} × {result.sites}, L={result.minLength})</span>
              </h3>
              {result.correctnessVerified && (
                <span className="tag emerald">
                  <CheckCircle2 size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
                  Verified ({result.verificationMode})
                </span>
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
              <div className="kpi-box">
                <div className="kpi-label">PBWT Median</div>
                <div className="kpi-value" style={{ fontSize: 15, color: "#5eead4" }}>
                  {result.pbwtMedianMs.toFixed(3)} ms
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Brute Median</div>
                <div className="kpi-value" style={{ fontSize: 15, color: "#fcd34d" }}>
                  {result.bruteRan ? `${result.bruteMedianMs.toFixed(3)} ms` : "Skipped"}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Speedup</div>
                <div className="kpi-value" style={{ fontSize: 15 }}>
                  {result.bruteRan ? `${result.speedup.toFixed(2)}×` : "—"}
                </div>
              </div>
              <div className="kpi-box">
                <div className="kpi-label">Matches</div>
                <div className="kpi-value" style={{ fontSize: 15 }}>
                  {result.matchCount.toLocaleString()}
                </div>
              </div>
            </div>

            <div style={{ height: 185 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ left: 20, right: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#233146" />
                  <XAxis type="number" stroke="#94a3b8" unit=" ms" />
                  <YAxis type="category" dataKey="algorithm" stroke="#94a3b8" width={140} />
                  <Tooltip
                    contentStyle={{
                      background: "#111824",
                      border: "1px solid #334663",
                      color: "#e2e8f0"
                    }}
                  />
                  <Bar dataKey="ms" fill="#14b8a6" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="panel-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <h3 className="panel-card-title">Measured Operation Counters (Single Pass)</h3>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Instrumented Counter</th>
                  <th>Measured Count</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Brute-force marker bit comparisons</td>
                  <td className="mono">{result.counters.bruteComparisons.toLocaleString()}</td>
                </tr>
                <tr>
                  <td>PBWT column updates (<span className="mono">pbwt_step</span>)</td>
                  <td className="mono">{result.counters.pbwtColumnUpdates.toLocaleString()}</td>
                </tr>
                <tr>
                  <td>PBWT order array writes (<span className="mono">M × N</span>)</td>
                  <td className="mono">{result.counters.pbwtOrderWrites.toLocaleString()}</td>
                </tr>
                <tr>
                  <td>PBWT divergence array writes (<span className="mono">M × N</span>)</td>
                  <td className="mono">{result.counters.pbwtDivergenceWrites.toLocaleString()}</td>
                </tr>
                <tr>
                  <td>Emitted qualifying match records (<span className="mono">R</span>)</td>
                  <td className="mono">{result.counters.emittedMatches.toLocaleString()}</td>
                </tr>
              </tbody>
            </table>
            <div className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
              PBWT runs (ms): [{result.pbwtRunsMs.map((v) => v.toFixed(3)).join(", ")}] · min{" "}
              {result.pbwtMinMs.toFixed(3)} / max {result.pbwtMaxMs.toFixed(3)}
            </div>
          </div>
        </div>
      )}

      {/* Complexity Reference & Historical Benchmark Report */}
      <div className="grid-2">
        <div className="panel-card">
          <h3 className="panel-card-title" style={{ marginBottom: 10 }}>
            Theoretical Time &amp; Auxiliary Space Complexity
          </h3>
          <table className="data-table">
            <thead>
              <tr>
                <th>Component</th>
                <th>Time</th>
                <th>Auxiliary Space</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Brute-force pairwise matcher</td>
                <td className="mono">O(M²N)</td>
                <td className="mono">O(1)</td>
              </tr>
              <tr>
                <td>PBWT array construction</td>
                <td className="mono">O(MN)</td>
                <td className="mono">O(M)</td>
              </tr>
              <tr>
                <td>PBWT + match reporting (R records)</td>
                <td className="mono">O(MN + R)</td>
                <td className="mono">O(M)</td>
              </tr>
              <tr>
                <td>Top-K binary min-heap</td>
                <td className="mono">O(R log K)</td>
                <td className="mono">O(K)</td>
              </tr>
              <tr>
                <td>Average-linkage similarity clustering</td>
                <td className="mono">O(M³)</td>
                <td className="mono">O(M²)</td>
              </tr>
            </tbody>
          </table>
        </div>

        <div className="panel-card">
          <div className="panel-card-header">
            <div>
              <h3 className="panel-card-title">Historical Report Results (report/benchmark.txt)</h3>
              <p className="panel-card-sub">{historical?.environment ?? ""}</p>
            </div>
          </div>
          {historical && (
            <>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>M × N (L)</th>
                    <th>Matches</th>
                    <th>PBWT (s)</th>
                    <th>Brute (s)</th>
                    <th>Speedup</th>
                    <th>Peak KiB</th>
                  </tr>
                </thead>
                <tbody>
                  {historical.rows.map((r) => (
                    <tr key={r.rows}>
                      <td className="mono">
                        {r.rows.toLocaleString()}×{r.sites} ({r.minLength})
                      </td>
                      <td className="mono">{r.matches.toLocaleString()}</td>
                      <td className="mono">{r.pbwtSeconds.toFixed(6)}</td>
                      <td className="mono">{r.bruteSeconds.toFixed(6)}</td>
                      <td className="mono" style={{ color: "#5eead4" }}>
                        {r.speedup.toFixed(1)}×
                      </td>
                      <td className="mono">
                        {r.peakKibPbwt}/{r.peakKibBrute}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="notice" style={{ marginTop: 8 }}>
                {historical.note}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

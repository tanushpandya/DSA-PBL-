import { useMemo, useState } from "react";
import { CheckCircle2, Database, FileText, Plus, Shuffle, Trash2, Upload } from "lucide-react";
import { api } from "../api";
import type { ActiveDataset, FixtureSummary } from "../types";

interface Props {
  dataset: ActiveDataset;
  fixtures: FixtureSummary[];
  onActivateDataset: (next: ActiveDataset, suggestedL?: number) => void;
}

type InputTab = "manual" | "bundled" | "upload" | "synthetic";

export function DatasetLabPage({ dataset, fixtures, onActivateDataset }: Props) {
  const [tab, setTab] = useState<InputTab>("manual");
  const [manualRows, setManualRows] = useState<string[]>(
    dataset.rowsPreview.length > 0 && dataset.rowsPreview.length <= 32
      ? dataset.rowsPreview
      : ["01011", "01111", "11001"]
  );
  const [selectedFixtureId, setSelectedFixtureId] = useState<string>(
    fixtures[0]?.id ?? "small-3x5"
  );
  const [uploadText, setUploadText] = useState<string>("");
  const [uploadFileName, setUploadFileName] = useState<string>("");

  const [genRows, setGenRows] = useState<number>(16);
  const [genSites, setGenSites] = useState<number>(32);
  const [genSeed, setGenSeed] = useState<number>(2014);
  const [genAncestors, setGenAncestors] = useState<number>(8);
  const [genMutPct, setGenMutPct] = useState<number>(2);

  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [selectedCell, setSelectedCell] = useState<{ row: number; site: number }>({
    row: 0,
    site: 0
  });

  /* Live client-side preview validation for manual rows */
  const manualAnalysis = useMemo(() => {
    const trimmed = manualRows.map((r) => r.trim());
    const count = trimmed.length;
    const width = count > 0 ? trimmed[0].length : 0;
    const emptyRow = trimmed.some((r) => r.length === 0);
    const equalLength = !emptyRow && trimmed.every((r) => r.length === width);
    const validBinary = trimmed.every((r) => /^[01]+$/.test(r));
    return {
      rows: trimmed,
      count,
      width,
      equalLength,
      validBinary,
      isValid: count > 0 && width > 0 && equalLength && validBinary
    };
  }, [manualRows]);

  async function applyManualDataset() {
    setStatusMsg(null);
    if (!manualAnalysis.isValid) {
      setStatusMsg({
        kind: "err",
        text: "All sequences must be non-empty, have equal length, and contain only 0 and 1."
      });
      return;
    }
    const panelText = `${manualAnalysis.count} ${manualAnalysis.width}\n${manualAnalysis.rows.join("\n")}\n`;
    setBusy(true);
    try {
      const res = await api.validateDataset(panelText);
      onActivateDataset({
        id: `manual-${Date.now()}`,
        name: `Manual Panel (${res.rowCount} × ${res.siteCount})`,
        sourceType: "manual",
        description: "User-edited binary sequences validated via panel_load_buffer() in C.",
        panelText,
        rowCount: res.rowCount,
        siteCount: res.siteCount,
        allelesIncluded: res.allelesIncluded,
        alleles: res.alleles ?? [],
        rowsPreview: manualAnalysis.rows.slice(0, 64),
        revision: dataset.revision + 1
      });
      setSelectedCell({ row: 0, site: 0 });
      setStatusMsg({
        kind: "ok",
        text: `Validated ${res.rowCount} × ${res.siteCount} panel in C backend and set as active dataset.`
      });
    } catch (e) {
      setStatusMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function loadBundledFixture(fixtureId: string) {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.loadFixture(fixtureId);
      const lines = res.panelText.trim().split(/\r?\n/).slice(1);
      onActivateDataset(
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
      setSelectedCell({ row: 0, site: 0 });
      setStatusMsg({
        kind: "ok",
        text: `Loaded fixture '${res.name}' (${res.rowCount} × ${res.siteCount}, suggested L=${res.defaultL}).`
      });
    } catch (e) {
      setStatusMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function validateAndApplyUpload() {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.validateDataset(uploadText);
      const lines = uploadText.trim().split(/\r?\n/).slice(1);
      onActivateDataset({
        id: `upload-${Date.now()}`,
        name: uploadFileName ? `Uploaded: ${uploadFileName}` : `Uploaded (${res.rowCount} × ${res.siteCount})`,
        sourceType: "upload",
        description: "Custom text panel validated by C panel_load_buffer().",
        panelText: uploadText,
        rowCount: res.rowCount,
        siteCount: res.siteCount,
        allelesIncluded: res.allelesIncluded,
        alleles: res.alleles ?? [],
        rowsPreview: lines.slice(0, 64),
        revision: dataset.revision + 1
      });
      setSelectedCell({ row: 0, site: 0 });
      setStatusMsg({
        kind: "ok",
        text: `Uploaded panel validated (${res.rowCount} rows × ${res.siteCount} markers).`
      });
    } catch (e) {
      setStatusMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function runSyntheticGenerator() {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.generateDataset({
        rows: genRows,
        sites: genSites,
        seed: genSeed,
        ancestors: genAncestors,
        mutationPercent: genMutPct
      });
      if (!res.panelTextIncluded || !res.panelText) {
        setStatusMsg({
          kind: "err",
          text: "Generated dataset is too large for interactive Studio visualization (> 524,288 cells). Use Benchmarks page for huge panels."
        });
        return;
      }
      const lines = res.panelText.trim().split(/\r?\n/).slice(1);
      onActivateDataset({
        id: `syn-${genRows}x${genSites}-s${genSeed}`,
        name: `Synthetic (${res.rowCount} × ${res.siteCount}, seed ${res.seed})`,
        sourceType: "synthetic",
        description: `Generated in C: ${res.ancestors} ancestors, 64-marker blocks, ${res.mutationPercent}% bit-flip rate.`,
        panelText: res.panelText,
        rowCount: res.rowCount,
        siteCount: res.siteCount,
        allelesIncluded: res.allelesIncluded,
        alleles: res.alleles ?? [],
        rowsPreview: lines.slice(0, 64),
        revision: dataset.revision + 1
      });
      setSelectedCell({ row: 0, site: 0 });
      setStatusMsg({
        kind: "ok",
        text: `Generated ${res.rowCount} × ${res.siteCount} synthetic panel in C (seed=${res.seed}).`
      });
    } catch (e) {
      setStatusMsg({ kind: "err", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  /* Windowed view for column-major grid */
  const maxGridRows = Math.min(dataset.rowCount, 24);
  const maxGridCols = Math.min(dataset.siteCount, 32);
  const clampedRow = Math.min(selectedCell.row, Math.max(0, dataset.rowCount - 1));
  const clampedSite = Math.min(selectedCell.site, Math.max(0, dataset.siteCount - 1));
  const flatIndex = clampedSite * dataset.rowCount + clampedRow;
  const flatBit = dataset.allelesIncluded ? dataset.alleles[flatIndex] : undefined;

  /* Window of 1D contiguous array around flatIndex */
  const flatStripLimit = Math.min(dataset.alleles.length, 64);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Four Input Methods */}
      <div className="panel-card">
        <div className="tab-bar">
          <button
            type="button"
            className={`btn ${tab === "manual" ? "btn-active" : ""}`}
            onClick={() => setTab("manual")}
          >
            <FileText size={13} />
            <span>A. Manual Sequences</span>
          </button>
          <button
            type="button"
            className={`btn ${tab === "bundled" ? "btn-active" : ""}`}
            onClick={() => setTab("bundled")}
          >
            <Database size={13} />
            <span>B. Bundled Fixtures ({fixtures.length})</span>
          </button>
          <button
            type="button"
            className={`btn ${tab === "upload" ? "btn-active" : ""}`}
            onClick={() => setTab("upload")}
          >
            <Upload size={13} />
            <span>C. Upload Panel File</span>
          </button>
          <button
            type="button"
            className={`btn ${tab === "synthetic" ? "btn-active" : ""}`}
            onClick={() => setTab("synthetic")}
          >
            <Shuffle size={13} />
            <span>D. C Synthetic Generator</span>
          </button>
        </div>

        {tab === "manual" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <span className="tag">Rows (M): {manualAnalysis.count}</span>
                <span className="tag">Markers (N): {manualAnalysis.width}</span>
                <span className={`tag ${manualAnalysis.equalLength ? "emerald" : "rose"}`}>
                  Equal lengths: {manualAnalysis.equalLength ? "Yes" : "No"}
                </span>
                <span className={`tag ${manualAnalysis.validBinary ? "emerald" : "rose"}`}>
                  Binary (0/1): {manualAnalysis.validBinary ? "Yes" : "Invalid chars"}
                </span>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    setManualRows((prev) => [
                      ...prev,
                      "0".repeat(Math.max(1, prev[0]?.length ?? 5))
                    ])
                  }
                >
                  <Plus size={13} />
                  <span>Add Row</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || !manualAnalysis.isValid}
                  onClick={applyManualDataset}
                >
                  <CheckCircle2 size={13} />
                  <span>Validate in C &amp; Activate</span>
                </button>
              </div>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {manualRows.map((rowText, idx) => (
                <div key={idx} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="mono" style={{ width: 52, fontSize: 12, color: "var(--text-secondary)" }}>
                    row {idx}
                  </span>
                  <input
                    type="text"
                    className="input-field mono"
                    style={{ flex: 1 }}
                    value={rowText}
                    onChange={(e) => {
                      const next = [...manualRows];
                      next[idx] = e.target.value;
                      setManualRows(next);
                    }}
                    aria-label={`Sequence row ${idx}`}
                  />
                  <button
                    type="button"
                    className="btn"
                    disabled={manualRows.length <= 1}
                    onClick={() => setManualRows((prev) => prev.filter((_, i) => i !== idx))}
                    title="Remove sequence"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === "bundled" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <select
                className="select-field"
                style={{ minWidth: 280 }}
                value={selectedFixtureId}
                onChange={(e) => setSelectedFixtureId(e.target.value)}
              >
                {fixtures.map((f) => (
                  <option key={f.id} value={f.id}>
                    [{f.category}] {f.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => loadBundledFixture(selectedFixtureId)}
              >
                <span>Load Fixture via C</span>
              </button>
            </div>
            {fixtures.find((f) => f.id === selectedFixtureId) && (
              <div className="notice info">
                <strong>{fixtures.find((f) => f.id === selectedFixtureId)?.relPath}:</strong>{" "}
                {fixtures.find((f) => f.id === selectedFixtureId)?.description} (Suggested L ={" "}
                {fixtures.find((f) => f.id === selectedFixtureId)?.defaultL})
              </div>
            )}
          </div>
        )}

        {tab === "upload" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <input
                type="file"
                accept=".txt,.panel"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  setUploadFileName(file.name);
                  const reader = new FileReader();
                  reader.onload = () => setUploadText(String(reader.result ?? ""));
                  reader.readAsText(file);
                }}
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy || uploadText.trim().length === 0}
                onClick={validateAndApplyUpload}
              >
                <span>Validate &amp; Activate Uploaded Panel</span>
              </button>
            </div>
            <textarea
              className="textarea-field mono"
              rows={5}
              placeholder={"3 5\n01011\n01111\n11001"}
              value={uploadText}
              onChange={(e) => setUploadText(e.target.value)}
            />
          </div>
        )}

        {tab === "synthetic" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
              <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                <span>Haplotypes (M)</span>
                <input
                  type="number"
                  min={1}
                  max={512}
                  className="input-field mono"
                  style={{ width: 90 }}
                  value={genRows}
                  onChange={(e) => setGenRows(Number(e.target.value) || 1)}
                />
              </label>
              <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                <span>Markers (N)</span>
                <input
                  type="number"
                  min={1}
                  max={1024}
                  className="input-field mono"
                  style={{ width: 90 }}
                  value={genSites}
                  onChange={(e) => setGenSites(Number(e.target.value) || 1)}
                />
              </label>
              <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                <span>Seed</span>
                <input
                  type="number"
                  min={0}
                  className="input-field mono"
                  style={{ width: 100 }}
                  value={genSeed}
                  onChange={(e) => setGenSeed(Number(e.target.value) || 0)}
                />
              </label>
              <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                <span>Ancestors</span>
                <input
                  type="number"
                  min={1}
                  max={64}
                  className="input-field mono"
                  style={{ width: 85 }}
                  value={genAncestors}
                  onChange={(e) => setGenAncestors(Number(e.target.value) || 1)}
                />
              </label>
              <label className="control-group" style={{ flexDirection: "column", alignItems: "flex-start" }}>
                <span>Flip %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  className="input-field mono"
                  style={{ width: 80 }}
                  value={genMutPct}
                  onChange={(e) => setGenMutPct(Number(e.target.value) || 0)}
                />
              </label>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={runSyntheticGenerator}
              >
                <Shuffle size={13} />
                <span>Generate in C</span>
              </button>
            </div>
            <div className="notice">
              Uses the exact LCG (<span className="mono">1664525 * state + 1013904223</span>) and
              64-marker ancestor block logic from <span className="mono">tools/sample_gen.c</span>.
            </div>
          </div>
        )}

        {statusMsg && (
          <div className={`notice ${statusMsg.kind === "ok" ? "ok" : "err"}`} style={{ marginTop: 10 }}>
            {statusMsg.text}
          </div>
        )}
      </div>

      {/* Column-Major Memory Representation Visualizer */}
      <div className="panel-card">
        <div className="panel-card-header">
          <div>
            <h3 className="panel-card-title">
              <span>Column-Major Memory Representation (HaplotypePanel)</span>
            </h3>
            <p className="panel-card-sub">
              Click any cell in the 2D haplotype matrix to inspect its exact 1D memory offset.
            </p>
          </div>
          <div className="mono tag amber">
            index = {clampedSite} * {dataset.rowCount} + {clampedRow} = {flatIndex}
          </div>
        </div>

        <div className="grid-2">
          <div>
            <div className="kpi-label" style={{ marginBottom: 6 }}>
              Logical 2D Panel ({maxGridRows} × {maxGridCols} shown)
            </div>
            <div className="scroll-box" style={{ padding: 10 }}>
              {dataset.allelesIncluded ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                    <span className="mono" style={{ width: 46, fontSize: 10, color: "var(--text-muted)" }}>
                      r\s
                    </span>
                    {Array.from({ length: maxGridCols }, (_, c) => (
                      <span
                        key={c}
                        className="mono"
                        style={{
                          width: 22,
                          textAlign: "center",
                          fontSize: 10,
                          color: c === clampedSite ? "#fcd34d" : "var(--text-muted)"
                        }}
                      >
                        {c}
                      </span>
                    ))}
                  </div>
                  {Array.from({ length: maxGridRows }, (_, r) => (
                    <div key={r} style={{ display: "flex", gap: 4, alignItems: "center" }}>
                      <span
                        className="mono"
                        style={{
                          width: 46,
                          fontSize: 11,
                          color: r === clampedRow ? "#fcd34d" : "var(--text-secondary)"
                        }}
                      >
                        row {r}
                      </span>
                      {Array.from({ length: maxGridCols }, (_, c) => {
                        const val = dataset.alleles[c * dataset.rowCount + r];
                        const isSel = r === clampedRow && c === clampedSite;
                        const isAxis = r === clampedRow || c === clampedSite;
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setSelectedCell({ row: r, site: c })}
                            className={`bit-cell ${val === 0 ? "bit-0" : "bit-1"}`}
                            style={{
                              cursor: "pointer",
                              borderColor: isSel
                                ? "#f59e0b"
                                : isAxis
                                ? "rgba(56, 189, 248, 0.4)"
                                : "transparent",
                              boxShadow: isSel ? "0 0 0 1px #f59e0b" : undefined
                            }}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="notice">
                  Matrix exceeds 131,072 cells; use smaller panels for cell-level 1D memory grid view.
                </div>
              )}
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="kpi-label">Selected Cell Mapping</div>
            <div className="panel-card" style={{ background: "var(--bg-inset)", padding: 12 }}>
              <div className="mono" style={{ fontSize: 12, color: "#5eead4", marginBottom: 6 }}>
                alleles[site * row_count + row]
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, fontSize: 12 }}>
                <div>
                  Selected Row: <span className="mono tag">{clampedRow}</span>
                </div>
                <div>
                  Selected Column (site): <span className="mono tag">{clampedSite}</span>
                </div>
                <div>
                  Memory Index: <span className="mono tag amber">{flatIndex}</span>
                </div>
                <div>
                  Stored Value:{" "}
                  <span className="mono tag teal">{flatBit !== undefined ? flatBit : "—"}</span>
                </div>
              </div>
            </div>

            <div className="kpi-label">
              Contiguous 1D <span className="mono">uint8_t alleles[]</span> Slice (first{" "}
              {flatStripLimit} bytes)
            </div>
            <div className="scroll-box" style={{ padding: 10 }}>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                {dataset.alleles.slice(0, flatStripLimit).map((b, i) => {
                  const isTarget = i === flatIndex;
                  const siteOfI = Math.floor(i / dataset.rowCount);
                  const rowOfI = i % dataset.rowCount;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setSelectedCell({ row: rowOfI, site: siteOfI })}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: "center",
                        padding: "3px 5px",
                        borderRadius: 4,
                        cursor: "pointer",
                        background: isTarget ? "var(--amber-dim)" : "var(--bg-surface)",
                        border: `1px solid ${isTarget ? "#f59e0b" : "var(--border)"}`
                      }}
                      title={`index ${i} -> (row ${rowOfI}, site ${siteOfI})`}
                    >
                      <span className="mono" style={{ fontSize: 9, color: "var(--text-muted)" }}>
                        [{i}]
                      </span>
                      <span
                        className="mono"
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: isTarget ? "#fcd34d" : b === 0 ? "#7dd3fc" : "#5eead4"
                        }}
                      >
                        {b}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

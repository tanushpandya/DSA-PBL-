import { useEffect, useMemo, useState } from "react";
import { Database, Dna, Download, GitFork, Play, Search, Upload } from "lucide-react";
import { api } from "../api";
import { SimilarityDendrogram } from "../components/SimilarityDendrogram";
import {
  parsePanel,
  parseRowLabels,
  parseVariantMetadata,
  parseVariantMap,
  toActiveDataset,
  type VariantMap
} from "../utils/panelMetadata";
import type { ActiveDataset, FixtureSummary, MatchesResponse, TreeResponse } from "../types";

type Result = { pbwt: MatchesResponse; brute: MatchesResponse };

interface Props {
  dataset: ActiveDataset;
  fixtures: FixtureSummary[];
  initialVariants: VariantMap;
  initialLabels: string[];
  onDataset: (dataset: ActiveDataset, variants?: VariantMap, labels?: string[]) => void;
  startupError?: string;
}

export function SingleWorkspace({ dataset, fixtures, initialVariants, initialLabels, onDataset, startupError = "" }: Props) {
  const [display, setDisplay] = useState<"binary" | "variants" | "atgc">("atgc");
  const [siteStart, setSiteStart] = useState(0);
  const [siteWindow, setSiteWindow] = useState<number | "all">(80);
  const [variants, setVariants] = useState<VariantMap>(initialVariants);
  const [labels, setLabels] = useState<string[]>(initialLabels);
  const [rowQuery, setRowQuery] = useState("");
  const [minLength, setMinLength] = useState(12);
  const [sortSites, setSortSites] = useState("");
  const [sitePreset, setSitePreset] = useState("first");
  const [rowOrder, setRowOrder] = useState<"sites" | "pbwt">("sites");
  const [result, setResult] = useState<Result | null>(null);
  const [tree, setTree] = useState<TreeResponse | null>(null);
  const [treeScale, setTreeScale] = useState<"linear" | "power">("power");
  const [treeRowIndices, setTreeRowIndices] = useState<number[]>([]);
  const [treeSelection, setTreeSelection] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [treeBusy, setTreeBusy] = useState(false);
  const [error, setError] = useState("");
  const [treeError, setTreeError] = useState("");

  useEffect(() => {
    setVariants(initialVariants);
    setLabels(initialLabels);
  }, [initialVariants, initialLabels]);

  const rows = useMemo(() => parsePanel(dataset.panelText), [dataset.panelText]);
  const sortedRows = useMemo(() => {
    if (rowOrder === "pbwt") {
      let order = rows.map((_, id) => id);
      for (let site = 0; site < dataset.siteCount; site++) {
        const zeroRows: number[] = [];
        const oneRows: number[] = [];
        for (const id of order) {
          (rows[id][site] === "0" ? zeroRows : oneRows).push(id);
        }
        order = zeroRows.concat(oneRows);
      }
      return order.map((id) => ({ id, sequence: rows[id] }));
    }

    let sites: number[];
    if (sitePreset === "first") {
      sites = Array.from({ length: Math.min(10, dataset.siteCount) }, (_, i) => i);
    } else if (sitePreset === "middle") {
      const start = Math.max(0, Math.floor(dataset.siteCount / 2) - 5);
      sites = Array.from({ length: Math.min(10, dataset.siteCount) }, (_, i) => start + i)
        .filter((site) => site < dataset.siteCount);
    } else if (sitePreset === "all") {
      sites = Array.from({ length: dataset.siteCount }, (_, i) => i);
    } else {
      sites = sortSites
        .split(",")
        .map((site) => Number(site.trim()))
        .filter((site) => Number.isInteger(site) && site >= 0 && site < dataset.siteCount);
    }

    return rows.map((sequence, id) => ({ id, sequence })).sort((a, b) => {
      for (const site of sites) {
        if (a.sequence[site] !== b.sequence[site]) {
          return a.sequence[site] < b.sequence[site] ? -1 : 1;
        }
      }
      return a.id - b.id;
    });
  }, [rows, rowOrder, sitePreset, sortSites, dataset.siteCount]);

  async function loadFixture(id: string) {
    if (!id) return;
    setError("");
    try {
      const response = await api.loadFixture(id);
      const nextVariants = response.variantMapText
        ? parseVariantMap(response.variantMapText)
        : response.variantsTsv ? parseVariantMetadata(response.variantsTsv) : { ref: new Uint8Array(), alt: new Uint8Array() };
      const nextLabels = response.labelsTsv ? parseRowLabels(response.labelsTsv) : [];
      onDataset(toActiveDataset(response, dataset.revision + 1), nextVariants, nextLabels);
      setVariants(nextVariants);
      setLabels(nextLabels);
      setResult(null);
      setTree(null);
      setTreeRowIndices([]);
      setRowOrder("sites");
      setRowQuery("");
      setMinLength(response.defaultL);
      setSiteStart(0);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function loadFiles(files: FileList | null) {
    if (!files?.length) return;
    const all = Array.from(files);
    const panelFile = all.find((f) => f.name.endsWith(".txt"));
    if (!panelFile) {
      setError("Choose a normalized panel .txt file. Variant and row TSV files are optional.");
      return;
    }
    setError("");
    try {
      const panelText = await panelFile.text();
      const checked = await api.validateDataset(panelText);
      const variantFile = all.find((f) => f.name.endsWith(".variants.tsv"));
      const labelFile = all.find((f) => /haplotypes\.tsv$/.test(f.name));
      const parsedVariants = variantFile
        ? parseVariantMetadata(await variantFile.text())
        : { ref: new Uint8Array(), alt: new Uint8Array() };
      const parsedLabels = labelFile ? parseRowLabels(await labelFile.text()) : [];
      onDataset({
        id: `upload-${Date.now()}`,
        name: panelFile.name,
        sourceType: "upload",
        description: "Uploaded normalized haplotype panel",
        panelText,
        rowCount: checked.rowCount,
        siteCount: checked.siteCount,
        allelesIncluded: false,
        alleles: [],
        rowsPreview: parsePanel(panelText).slice(0, 64),
        revision: dataset.revision + 1
      }, parsedVariants, parsedLabels);
      setVariants(parsedVariants);
      setLabels(parsedLabels);
      setResult(null);
      setTree(null);
      setTreeRowIndices([]);
      setRowOrder("sites");
      setRowQuery("");
      setSiteStart(0);
      setMinLength((current) => Math.min(current, checked.siteCount));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function runBoth() {
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const hasRow = rowQuery.trim() !== "";
      const common = {
        panelText: dataset.panelText,
        minLength: Math.min(minLength, dataset.siteCount),
        hasRowFilter: hasRow,
        rowFilter: Number(rowQuery),
        limit: 1000
      };
      const [pbwt, brute] = await Promise.all([
        api.findMatches({ ...common, algorithm: "pbwt" }),
        api.findMatches({ ...common, algorithm: "brute" })
      ]);
      setResult({ pbwt, brute });
      setRowOrder("pbwt");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function buildTree() {
    setTreeBusy(true);
    setTreeError("");
    setTree(null);
    try {
      const take = Math.min(64, rows.length);
      const indices = rows.length <= 64
        ? rows.map((_, i) => i)
        : Array.from({ length: take }, (_, i) => Math.floor(i * rows.length / take));
      const subset = `${take} ${dataset.siteCount}\n${indices.map((i) => rows[i]).join("\n")}\n`;
      const data = await api.tree({ panelText: subset, start: 0, end: dataset.siteCount });
      setTree(data);
      setTreeRowIndices(indices);
      setTreeSelection(data.nodes.length - 1);
    } catch (e) {
      setTreeError((e as Error).message);
    } finally {
      setTreeBusy(false);
    }
  }

  function downloadTree() {
    if (!tree) return;
    const svg = document.querySelector("#similarity-tree-svg svg");
    if (!svg) return;
    const blob = new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${dataset.id}-similarity-tree.svg`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  const paddedSiteCount = dataset.siteCount + (dataset.siteCount % 2);
  const visibleStart = display === "atgc" ? Math.floor(siteStart / 2) * 2 : siteStart;
  const visibleSiteLimit = display === "atgc" ? paddedSiteCount : dataset.siteCount;
  const visibleEnd = siteWindow === "all"
    ? visibleSiteLimit
    : Math.min(visibleSiteLimit, visibleStart + siteWindow);

  function showRow(sequence: string): string {
    if (display === "binary") return sequence.slice(visibleStart, visibleEnd);
    if (display === "variants") {
      if (variants.ref.length !== dataset.siteCount || variants.alt.length !== dataset.siteCount) return "";
      let translated = "";
      for (let site = visibleStart; site < visibleEnd; site++) {
        translated += String.fromCharCode(sequence.charCodeAt(site) === 48 ? variants.ref[site] : variants.alt[site]);
      }
      return translated;
    }

    const encoded: string[] = [];
    const bases = ["A", "T", "G", "C"];
    for (let site = visibleStart; site < visibleEnd; site += 2) {
      const first = sequence[site] === "1" ? 2 : 0;
      const second = sequence[site + 1] === "1" ? 1 : 0;
      encoded.push(bases[first + second]);
    }
    return encoded.join("");
  }

  function shortRowLabel(row: number): string {
    const label = labels[row];
    if (!label) return `row ${row}`;
    const match = label.match(/^row\s+\d+:\s*(\S+)(?:\s+\[([^\]]+)\])?\s+haplotype\s+(.+)$/i);
    if (match) return `${match[1]}·${match[3]}${match[2] ? `·${match[2]}` : ""}`;
    return label.length > 18 ? `${label.slice(0, 17)}…` : label;
  }

  const treeLabels = treeRowIndices.map((row) => shortRowLabel(row));

  const speedPercent = result
    ? result.brute.elapsedMs === 0
      ? 0
      : ((result.brute.elapsedMs - result.pbwt.elapsedMs) / result.brute.elapsedMs) * 100
    : null;
  const matchCountsAgree = result !== null &&
    result.pbwt.totalUnfiltered === result.brute.totalUnfiltered &&
    result.pbwt.totalFiltered === result.brute.totalFiltered;

  return (
    <main className="workspace">
      <header className="workspace-header">
        <div className="brand-lockup">
          <div className="brand-mark"><Dna size={25} strokeWidth={1.8} aria-hidden="true" /></div>
          <div className="brand-copy">
            <span className="brand-kicker">PBWT Studio · Genomic analysis</span>
            <h1>Haplotype explorer</h1>
            <p>Inspect panels, compare matching algorithms, and explore shared sequence structure.</p>
          </div>
        </div>
        <div className="backend-status"><span className="status-dot" />C backend ready</div>
      </header>
      {startupError && <p className="error-text">{startupError}</p>}

      <div className="workspace-grid">
        <section className="workspace-left panel-card">
          <div className="panel-heading">
            <span className="panel-heading-icon"><Database size={18} aria-hidden="true" /></span>
            <div>
              <span className="section-kicker">Dataset</span>
              <h2>Haplotype panel</h2>
            </div>
          </div>
          <div className="plain-row dataset-controls">
            <label htmlFor="dataset-select">Dataset</label>
            <select
              id="dataset-select"
              value={fixtures.some((fixture) => fixture.id === dataset.id) ? dataset.id : ""}
              onChange={(event) => loadFixture(event.target.value)}
            >
              {!fixtures.some((fixture) => fixture.id === dataset.id) && (
                <option value="">{dataset.name}</option>
              )}
              {fixtures.map((fixture) => (
                <option key={fixture.id} value={fixture.id}>
                  {fixture.name}
                </option>
              ))}
            </select>
            <label className="file-label">
              <Upload size={15} aria-hidden="true" />
              Load panel + optional metadata
              <input
                type="file"
                multiple
                accept=".txt,.tsv"
                onChange={(event) => loadFiles(event.target.files)}
              />
            </label>
          </div>

          <div className="dataset-summary">
            {dataset.name} · {dataset.rowCount} haplotypes × {dataset.siteCount} sites
          </div>
          <div className="plain-row">
            <span>Display</span>
            <label>
              <input type="radio" checked={display === "binary"} onChange={() => setDisplay("binary")} />
              Binary
            </label>
            <label>
              <input type="radio" checked={display === "variants"} onChange={() => setDisplay("variants")} />
              REF/ALT
            </label>
            <label>
              <input
                type="radio"
                checked={display === "atgc"}
                onChange={() => {
                  setSiteStart(Math.floor(siteStart / 2) * 2);
                  setDisplay("atgc");
                }}
              />
              ATGC (2-bit)
            </label>
            <small>
              {display === "variants" && variants.ref.length !== dataset.siteCount
                ? "Load variant metadata to show reference/alternate bases."
                : display === "variants" ? "0→REF, 1→ALT at each marker."
                  : display === "atgc" ? "Pairs: 00→A, 01→T, 10→G, 11→C; odd final site is padded with 0." : ""}
            </small>
          </div>
          <div className="plain-row sequence-window-controls">
            <label htmlFor="site-start">Show sites from</label>
            <input
              id="site-start"
              type="number"
              min="0"
              max={Math.max(0, dataset.siteCount - 1)}
              value={siteStart}
              onChange={(event) => {
                const next = Math.max(0, Math.min(dataset.siteCount - 1, Number(event.target.value) || 0));
                setSiteStart(display === "atgc" ? Math.floor(next / 2) * 2 : next);
              }}
            />
            <label htmlFor="site-window">Window</label>
            <select
              id="site-window"
              value={siteWindow}
              onChange={(event) => setSiteWindow(event.target.value === "all" ? "all" : Number(event.target.value))}
            >
              <option value={40}>40 sites</option>
              <option value={80}>80 sites</option>
              <option value={160}>160 sites</option>
              <option value="all">All sites</option>
            </select>
            <small>Showing [{visibleStart}, {visibleEnd}){display === "atgc" ? " · encoded bases" : ""}</small>
          </div>

          <div className="haplotype-window" tabIndex={0}>
            {sortedRows.map(({ id, sequence }) => (
              <div className="haplotype-row" key={id}>
                <span title={labels[id] ?? `row ${id}`}>{labels[id] ?? `row ${id}`}</span>
                <code>{showRow(sequence)}</code>
              </div>
            ))}
          </div>

          <fieldset className="sort-controls">
            <legend>Sequence ordering</legend>
            <div className="plain-row">
              <label htmlFor="row-order">Rows</label>
              <select id="row-order" value={rowOrder} onChange={(event) => setRowOrder(event.target.value as "sites" | "pbwt")}>
                <option value="sites">Sort by selected sites</option>
                <option value="pbwt">Final PBWT order</option>
              </select>
              {rowOrder === "sites" && (
                <>
                  <label htmlFor="sort-sites">Sites</label>
                  <input
                    id="sort-sites"
                    value={sitePreset === "custom" ? sortSites : ""}
                    onChange={(event) => {
                      setSortSites(event.target.value);
                      setSitePreset("custom");
                    }}
                    placeholder="e.g. 0, 4, 8"
                  />
                  <select value={sitePreset} onChange={(event) => setSitePreset(event.target.value)}>
                    <option value="first">First 10 sites</option>
                    <option value="middle">Middle 10 sites</option>
                    <option value="all">All sites</option>
                    <option value="custom">Custom</option>
                  </select>
                </>
              )}
            </div>
            {rowOrder === "pbwt" && <small>Stable PBWT order after the final site.</small>}
          </fieldset>
          <section className="work-block">
            <h2 className="section-title"><Search size={18} aria-hidden="true" />Search and timing</h2>
            <div className="plain-row">
              <label htmlFor="row-query">Haplotype row</label>
              <input
                id="row-query"
                type="number"
                min="0"
                max={Math.max(0, dataset.rowCount - 1)}
                step="1"
                value={rowQuery}
                onChange={(event) => setRowQuery(event.target.value)}
              />
              <span>blank = compare all pairs</span>
            </div>
            <div className="plain-row">
              <label htmlFor="min-length">Minimum match length</label>
              <input
                id="min-length"
                type="number"
                min="1"
                max={dataset.siteCount}
                value={minLength}
                onChange={(event) => setMinLength(Math.max(1, Math.min(dataset.siteCount, Number(event.target.value) || 1)))}
              />
              <button className="plain-button primary" onClick={runBoth} disabled={busy || dataset.rowCount < 2}>
                <Play size={15} aria-hidden="true" />
                {busy ? "Running…" : "Run PBWT + brute force"}
              </button>
            </div>

            {error && <p className="error-text">{error}</p>}
            {result && (
              <div className="timing-grid">
                <div>
                  <b>PBWT</b>
                  <strong>{result.pbwt.elapsedMs.toFixed(4)} ms</strong>
                  <span>{result.pbwt.totalUnfiltered.toLocaleString()} matches · {result.pbwt.siteCount.toLocaleString()} markers traversed</span>
                </div>
                <div>
                  <b>Brute force</b>
                  <strong>{result.brute.elapsedMs.toFixed(4)} ms</strong>
                  <span>{result.brute.totalUnfiltered.toLocaleString()} matches · {result.brute.comparisons.toLocaleString()} comparisons</span>
                </div>
                <div>
                  <b>PBWT speedup</b>
                  <strong>{speedPercent !== null ? `${speedPercent >= 0 ? "+" : ""}${speedPercent.toFixed(2)}%` : "—"}</strong>
                  <span>{speedPercent !== null && speedPercent >= 0 ? "less runtime than brute force" : "more runtime than brute force"}</span>
                </div>
              </div>
            )}
            {result && (
              <p className={matchCountsAgree ? "validation-text" : "error-text"}>
                Match-count cross-check {matchCountsAgree ? "passed" : "failed"}: PBWT and brute force
                {matchCountsAgree ? " returned the same counts." : " returned different counts."}
                {" "}Run <code>make validate-real-data</code> to compare every interval against a direct scan.
              </p>
            )}
            {result && (
              <div className="match-list">
                {result.pbwt.matches.slice(0, 30).map((match, index) => (
                  <div key={index}>
                    rows {match.rowA}–{match.rowB} · sites [{match.start}, {match.end}) · length {match.length}
                  </div>
                ))}
              </div>
            )}
          </section>
        </section>

        <section className="workspace-right">
          <section className="work-block tree-block panel-card">
              <div className="panel-heading">
                <span className="panel-heading-icon tree-icon"><GitFork size={18} aria-hidden="true" /></span>
                <div>
                  <span className="section-kicker">Relationships</span>
                  <h2>Similarity tree</h2>
                </div>
              </div>
              <p className="tree-description">
                Close matches merge on the left; broader groups merge toward the right. Branch color tracks
                distance: teal is closer, amber is less similar. Distance = 1 − longest shared run / selected window.
                Power spacing gives high-distance merges more room; tick labels always show the true distance.
                Large panels use an evenly spaced 64-haplotype sample.
              </p>
              <div className="tree-toolbar">
              <label>Sites</label>
                <span className="site-range">0–{Math.max(0, dataset.siteCount - 1)} <span>all markers</span></span>
                <div className="tree-scale-control">
                  <label htmlFor="tree-scale">Spacing</label>
                  <select id="tree-scale" value={treeScale} onChange={(event) => setTreeScale(event.target.value as "linear" | "power")}>
                    <option value="power">Power · p=2</option>
                    <option value="linear">Linear</option>
                  </select>
                </div>
                <button className="plain-button primary" onClick={buildTree} disabled={treeBusy || dataset.rowCount < 2}>
                  <GitFork size={15} aria-hidden="true" />
                {treeBusy ? "Building…" : "Create similarity tree"}
              </button>
              <button className="plain-button" onClick={downloadTree} disabled={!tree}>
                  <Download size={15} aria-hidden="true" />
                Download SVG
              </button>
            </div>
            {treeError && <p className="error-text">{treeError}</p>}
            {tree && (
              <>
                  <div className="tree-legend" aria-label="Tree branch distance legend">
                    <span>Closer</span>
                    <span className="tree-legend-ramp" />
                    <span>Less similar</span>
                  </div>
                <div className="tree-meta">
                  Tree for {tree.rows} rows · select a node to inspect: {treeSelection === null
                    ? "—"
                    : `node ${treeSelection} (size ${tree.nodes[treeSelection]?.size ?? 1}, distance ${(tree.nodes[treeSelection]?.distance ?? 0).toFixed(4)})`}
                </div>
                <div id="similarity-tree-svg" className="tree-window">
                  <SimilarityDendrogram data={tree} rowLabels={treeLabels} selected={treeSelection} scale={treeScale} onSelect={setTreeSelection} />
                </div>
                <div className="tree-navigate">
                  <label htmlFor="tree-node">Tree node</label>
                  <select id="tree-node" value={treeSelection ?? ""} onChange={(event) => setTreeSelection(Number(event.target.value))}>
                    {tree.nodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        node {node.id} · {node.size === 1
                          ? treeLabels[node.id] ?? `row ${treeRowIndices[node.id] ?? node.id}`
                          : `${node.size} rows, distance ${node.distance.toFixed(3)}`}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </section>
        </section>
      </div>
    </main>
  );
}

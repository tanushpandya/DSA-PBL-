import { Code2, Cpu, FileCode2, X } from "lucide-react";
import type { InspectorItem, InspectorLiveState } from "../types";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  items: Record<string, InspectorItem>;
  relevantStructs: string[];
  selectedStruct: string;
  onSelectStruct: (name: string) => void;
  liveState: InspectorLiveState | null;
}

export function DataStructureInspector({
  isOpen,
  onClose,
  items,
  relevantStructs,
  selectedStruct,
  onSelectStruct,
  liveState
}: Props) {
  if (!isOpen) return null;

  const activeName = items[selectedStruct]
    ? selectedStruct
    : relevantStructs.find((s) => items[s]) || Object.keys(items)[0];
  const item = activeName ? items[activeName] : undefined;

  return (
    <aside className="inspector-drawer" aria-label="Data Structure Inspector">
      <div className="panel-card-header" style={{ marginBottom: 4 }}>
        <div className="panel-card-title">
          <Code2 size={16} color="#14b8a6" />
          <span>Data Structure Inspector</span>
        </div>
        <button type="button" className="btn" onClick={onClose} title="Close Inspector">
          <X size={14} />
        </button>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {relevantStructs.map((name) => (
          <button
            key={name}
            type="button"
            className={`btn ${activeName === name ? "btn-active" : ""}`}
            style={{ padding: "4px 8px", fontSize: 11 }}
            onClick={() => onSelectStruct(name)}
          >
            <span className="mono">{name}</span>
          </button>
        ))}
      </div>

      {item ? (
        <>
          <div className="panel-card" style={{ padding: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span className="mono" style={{ fontSize: 14, fontWeight: 700, color: "#5eead4" }}>
                {item.name}
              </span>
              <span className="tag">
                <FileCode2 size={11} style={{ verticalAlign: "middle", marginRight: 4 }} />
                {item.file}
                {item.startLine ? `:${item.startLine}-${item.endLine}` : ""}
              </span>
            </div>

            <div style={{ marginTop: 10 }}>
              <div className="kpi-label" style={{ marginBottom: 4 }}>
                Actual C Declaration
              </div>
              <pre className="code-block">{item.declaration}</pre>
            </div>

            <div style={{ marginTop: 10 }}>
              <div className="kpi-label" style={{ marginBottom: 3 }}>
                Memory Representation
              </div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{item.memory}</div>
            </div>

            <div style={{ marginTop: 10 }}>
              <div className="kpi-label" style={{ marginBottom: 3 }}>
                Academic Role
              </div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{item.purpose}</div>
            </div>
          </div>

          {liveState && (
            <div className="panel-card" style={{ padding: 12 }}>
              <div className="panel-card-title" style={{ marginBottom: 8 }}>
                <Cpu size={14} color="#f59e0b" />
                <span>Live Runtime Snapshot</span>
              </div>
              <div style={{ fontSize: 12, color: "#fcd34d", marginBottom: 8 }}>
                {liveState.currentOperation}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                {Object.entries(liveState.values).map(([k, v]) => (
                  <div
                    key={k}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 8,
                      borderBottom: "1px solid var(--border)",
                      paddingBottom: 4,
                      fontSize: 12
                    }}
                  >
                    <span className="mono" style={{ color: "var(--text-muted)" }}>
                      {k}
                    </span>
                    <span
                      className="mono"
                      style={{
                        color: "var(--text-primary)",
                        textAlign: "right",
                        wordBreak: "break-word"
                      }}
                    >
                      {String(v)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      ) : (
        <div className="notice">Loading C struct definitions from repository...</div>
      )}
    </aside>
  );
}

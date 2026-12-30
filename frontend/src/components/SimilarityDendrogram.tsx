import type { TreeResponse } from "../types";

interface Props {
  data: TreeResponse;
  rowLabels: string[];
  selected: number | null;
  scale: "linear" | "power";
  onSelect: (id: number) => void;
}

const CHART_WIDTH = 1020;
const LABEL_X = 230;
const PLOT_LEFT = 248;
const PLOT_RIGHT = 992;
const TOP = 50;
const LEAF_GAP = 18;
const BOTTOM = 38;

function branchColor(distance: number, minDistance: number, maxDistance: number): string {
  const span = maxDistance - minDistance;
  const similarity = span === 0
    ? Math.max(0, Math.min(1, distance))
    : (distance - minDistance) / span;
  const hue = 164 - similarity * 132;
  return `hsl(${hue} 48% 37%)`;
}

export function SimilarityDendrogram({ data, rowLabels, selected, scale, onSelect }: Props) {
  if (data.rows < 2 || data.nodes.length < 2) return <p>At least two haplotypes are needed to display a tree.</p>;

  const height = TOP + data.rows * LEAF_GAP + BOTTOM;
  const leafY = new Map<number, number>();
  const nodeY = new Map<number, number>();
  let leafIndex = 0;
  const root = data.nodes.length - 1;

  const placeLeaves = (id: number): number => {
    const node = data.nodes[id];
    if (!node || node.size === 1) {
      const y = TOP + leafIndex++ * LEAF_GAP + LEAF_GAP / 2;
      leafY.set(id, y);
      nodeY.set(id, y);
      return y;
    }
    const y = (placeLeaves(node.left) + placeLeaves(node.right)) / 2;
    nodeY.set(id, y);
    return y;
  };
  placeLeaves(root);

  const merges = data.nodes.filter((node) => node.size > 1);
  const distances = merges.map((node) => node.distance);
  const minDistance = Math.min(...distances);
  const maxDistance = Math.max(...distances);
  const span = maxDistance - minDistance;
  const axisMin = span === 0 ? 0 : minDistance;
  const axisMax = span === 0 ? 1 : maxDistance;
  const scaleFraction = (fraction: number): number => scale === "power" ? fraction * fraction : fraction;
  const xFor = (id: number): number => {
    const node = data.nodes[id];
    if (!node || node.size === 1) return PLOT_LEFT;
    const fraction = span === 0
      ? node.distance
      : (node.distance - minDistance) / span;
    return PLOT_LEFT + scaleFraction(Math.max(0, Math.min(1, fraction))) * (PLOT_RIGHT - PLOT_LEFT);
  };

  const tickFractions = [0, 0.25, 0.5, 0.75, 1];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      className="dendrogram"
      width={CHART_WIDTH}
      height={height}
      viewBox={`0 0 ${CHART_WIDTH} ${height}`}
      role="img"
      aria-label={`Horizontal similarity dendrogram for ${data.rows} haplotypes`}
    >
      <rect className="tree-canvas" width="100%" height="100%" />
      <text x={PLOT_LEFT} y="22" className="tree-axis-title">
        CLOSER MATCHES
      </text>
      <text x={PLOT_RIGHT} y="22" textAnchor="end" className="tree-axis-title">
        {scale === "power" ? "BROADER MERGES · POWER SPACING (P=2)" : "BROADER MERGES · LINEAR DISTANCE"}
      </text>

      {tickFractions.map((fraction) => {
        const x = PLOT_LEFT + scaleFraction(fraction) * (PLOT_RIGHT - PLOT_LEFT);
        const distance = axisMin + fraction * (axisMax - axisMin);
        return (
          <g key={fraction} aria-hidden="true">
            <line className="tree-grid-line" x1={x} y1={TOP - 3} x2={x} y2={height - BOTTOM + 2} />
            <text x={x} y={TOP - 10} textAnchor="middle" className="tree-tick-label">
              {distance.toFixed(3)}
            </text>
          </g>
        );
      })}

      {merges.map((node) => {
        const leftX = xFor(node.left);
        const rightX = xFor(node.right);
        const mergeX = xFor(node.id);
        const leftY = nodeY.get(node.left) ?? TOP;
        const rightY = nodeY.get(node.right) ?? TOP;
        const color = selected === node.id ? "#b76545" : branchColor(node.distance, minDistance, maxDistance);
        return (
          <g
            key={node.id}
            onClick={() => onSelect(node.id)}
            className="tree-merge"
            role="button"
            tabIndex={0}
            aria-label={`Merge node ${node.id}, ${node.size} rows, distance ${node.distance.toFixed(3)}`}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") onSelect(node.id);
            }}
          >
            <title>{`${node.size} haplotypes merge at distance ${node.distance.toFixed(4)}`}</title>
            <path
              d={`M ${leftX} ${leftY} H ${mergeX} V ${rightY} H ${rightX}`}
              fill="none"
              stroke={color}
              strokeWidth={selected === node.id ? 3 : 2}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={selected === node.id ? 1 : 0.82}
            />
            <circle
              className="tree-merge-point"
              cx={mergeX}
              cy={nodeY.get(node.id)}
              r={selected === node.id ? 5 : 3}
              fill={selected === node.id ? "#fffaf0" : color}
              stroke={color}
              strokeWidth={selected === node.id ? 2.5 : 1}
            />
          </g>
        );
      })}

      {Array.from({ length: data.rows }, (_, row) => {
        const y = leafY.get(row) ?? TOP;
        const label = rowLabels[row] ?? `row ${row}`;
        return (
          <g key={row}>
            <text
              x={LABEL_X}
              y={y + 4}
              textAnchor="end"
              className={`tree-leaf-label${selected === row ? " is-selected" : ""}`}
            >
              {label}
            </text>
            <circle className="tree-leaf-point" cx={PLOT_LEFT} cy={y} r="3.5" />
          </g>
        );
      })}
    </svg>
  );
}

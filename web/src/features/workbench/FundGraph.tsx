import { useMemo } from "react";
import type { SuspiciousPath } from "../../api/types";
import { cx, ZoomControls } from "../../components/ui";
import { usePanZoom } from "../../hooks/usePanZoom";
import { formatCompactAmount, formatScore, shortId } from "../../lib/format";
import { directionLabel } from "../../lib/labels";
import { layoutFundGraph, type FundEdge, type FundNode } from "./fundGraphLayout";

export type GraphFocus =
  | { kind: "pair"; key: string }
  | { kind: "node"; id: string }
  | { kind: "transaction"; id: string }
  | null;

interface Props {
  rootId: string;
  rootScore: number;
  paths: SuspiciousPath[];
  associationScores: Map<string, number>;
  focus: GraphFocus;
  onSelectEdge: (edge: FundEdge) => void;
  onSelectNode: (id: string) => void;
}

const MARKERS = ["incoming", "outgoing", "both"] as const;
const GLYPHS = { incoming: "入", outgoing: "出", both: "双" } as const;

export function FundGraph({ rootId, rootScore, paths, associationScores, focus, onSelectEdge, onSelectNode }: Props) {
  const graph = useMemo(() => layoutFundGraph(paths, rootId), [paths, rootId]);
  const { viewBox } = graph;
  const panZoom = usePanZoom({
    center: { x: viewBox.x + viewBox.width / 2, y: viewBox.y + viewBox.height / 2 },
  });

  const maxAmount = Math.max(1, ...graph.edges.map((edge) => edge.totalAmount));
  const related = useMemo(() => relatedSets(graph.edges, focus), [graph.edges, focus]);

  if (!graph.edges.length) {
    return (
      <div className="graph-stage">
        <div className="graph-empty">当前筛选条件下没有可展示的资金链路</div>
      </div>
    );
  }

  return (
    <div className={cx("graph-stage", panZoom.dragging && "dragging")}>
      <svg
        ref={panZoom.svgRef}
        className="fund-graph"
        viewBox={`${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`}
        role="img"
        aria-label="账户资金流向图"
      >
        <defs>
          {MARKERS.map((tone) => (
            <marker
              key={tone}
              id={`fund-arrow-${tone}`}
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="11"
              markerHeight="11"
              markerUnits="userSpaceOnUse"
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" className={`arrow-${tone}`} />
            </marker>
          ))}
        </defs>
        <g transform={panZoom.transform}>
          <ColumnGuides nodes={graph.nodes} viewBox={viewBox} />
          {graph.edges.map((edge) => {
            const state = related ? (related.edges.has(edge.key) ? "focused" : "dimmed") : "idle";
            const width = 1.4 + (Math.log1p(edge.totalAmount) / Math.log1p(maxAmount)) * 3.2;
            return (
              <g
                key={edge.key}
                className={cx("fund-edge", `fund-edge-${edge.direction}`, `is-${state}`)}
                data-interactive
                onClick={() => onSelectEdge(edge)}
              >
                <title>
                  {`${edge.payer} → ${edge.payee} · ${edge.steps.length} 笔 · ¥${formatCompactAmount(edge.totalAmount)}`}
                </title>
                <path className="fund-edge-hit" d={edge.d} />
                <path
                  className="fund-edge-line"
                  d={edge.d}
                  style={{ strokeWidth: width }}
                  markerEnd={`url(#fund-arrow-${edge.direction})`}
                />
                <text className="fund-edge-label" x={edge.labelX} y={edge.labelY}>
                  {formatCompactAmount(edge.totalAmount)}
                  {edge.steps.length > 1 ? ` ×${edge.steps.length}` : ""}
                </text>
              </g>
            );
          })}
          {graph.nodes.map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              rootScore={rootScore}
              associationScore={associationScores.get(node.id)}
              state={related ? (related.nodes.has(node.id) ? "focused" : "dimmed") : "idle"}
              selected={focus?.kind === "node" && focus.id === node.id}
              onSelect={onSelectNode}
            />
          ))}
        </g>
      </svg>
      <div className="graph-overlay graph-overlay-top">
        <ZoomControls onZoomIn={panZoom.zoomIn} onZoomOut={panZoom.zoomOut} onReset={panZoom.reset} />
      </div>
      <div className="graph-legend" aria-hidden="true">
        <span>
          <i className="legend-swatch legend-root" />
          当前账户
        </span>
        <span>
          <i className="legend-line legend-incoming" />
          资金流入
        </span>
        <span>
          <i className="legend-line legend-outgoing" />
          资金流出
        </span>
        <span>线宽 = 金额 · 拖拽平移 · 滚轮缩放</span>
      </div>
    </div>
  );
}

function ColumnGuides({ nodes, viewBox }: { nodes: FundNode[]; viewBox: { y: number; height: number } }) {
  const columns = [...new Set(nodes.map((node) => node.column))].sort((a, b) => a - b);
  return (
    <g className="column-guides" aria-hidden="true">
      {columns.map((column) => {
        const x = nodes.find((node) => node.column === column)?.x ?? 0;
        const label = column === 0 ? "研判账户" : `${column < 0 ? "上游" : "下游"} ${Math.abs(column)} 跳`;
        return (
          <g key={column}>
            <line x1={x} x2={x} y1={viewBox.y + 34} y2={viewBox.y + viewBox.height - 20} />
            <text x={x} y={viewBox.y + 24}>
              {label}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function NodeCard({
  node,
  rootScore,
  associationScore,
  state,
  selected,
  onSelect,
}: {
  node: FundNode;
  rootScore: number;
  associationScore: number | undefined;
  state: "idle" | "focused" | "dimmed";
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const x = -node.width / 2;
  const y = -node.height / 2;
  const tone = node.root ? "root" : (node.direction ?? "outgoing");
  const meta = node.root
    ? `风险 ${formatScore(rootScore)}`
    : `${node.hop} 跳 · ${directionLabel(node.direction ?? "outgoing")}${
        associationScore !== undefined ? ` · 关联 ${formatScore(associationScore)}` : ""
      }`;
  return (
    <g
      className={cx("fund-node", `fund-node-${tone}`, `is-${state}`, selected && "is-selected")}
      transform={`translate(${node.x} ${node.y})`}
      data-interactive
      role="button"
      tabIndex={0}
      aria-label={`账户 ${node.id}`}
      onClick={() => onSelect(node.id)}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect(node.id);
        }
      }}
    >
      <title>{`${node.id} · ${meta}`}</title>
      <rect className="fund-node-card" x={x} y={y} width={node.width} height={node.height} rx={node.root ? 14 : 11} />
      <circle className="fund-node-avatar" cx={x + 26} cy={0} r={node.root ? 16 : 14} />
      <text className="fund-node-avatar-label" x={x + 26} y={4.5}>
        {node.root ? "根" : GLYPHS[node.direction ?? "outgoing"]}
      </text>
      <text className="fund-node-id" x={x + 50} y={-3}>
        {shortId(node.id, node.root ? 15 : 13)}
      </text>
      <text className="fund-node-meta" x={x + 50} y={15}>
        {meta}
      </text>
    </g>
  );
}

function relatedSets(edges: FundEdge[], focus: GraphFocus) {
  if (!focus) return null;
  const nodes = new Set<string>();
  const keys = new Set<string>();
  for (const edge of edges) {
    const hit =
      (focus.kind === "pair" && edge.key === focus.key) ||
      (focus.kind === "node" && (edge.payer === focus.id || edge.payee === focus.id)) ||
      (focus.kind === "transaction" && edge.steps.some((step) => step.transaction_id === focus.id));
    if (hit) {
      keys.add(edge.key);
      nodes.add(edge.payer);
      nodes.add(edge.payee);
    }
  }
  if (focus.kind === "node") nodes.add(focus.id);
  return keys.size || nodes.size ? { nodes, edges: keys } : null;
}

import { useMemo, useState } from "react";
import type { SnapshotDetail } from "../../api/types";
import { cx, Segmented, ZoomControls } from "../../components/ui";
import { usePanZoom } from "../../hooks/usePanZoom";
import { formatCompactAmount, formatInteger, formatLargeAmount, formatMinute } from "../../lib/format";
import { LABEL_TONE_NAMES, labelTone } from "../../lib/labels";
import { focusSubgraph, normalizeIds, placeGraph, VIEW, type GraphMode, type PlacedEdge, type PlacedNode } from "./snapshotLayout";

type Selection = { kind: "node"; id: string } | { kind: "edge"; index: number } | null;

const MODES: Array<{ value: GraphMode; label: string }> = [
  { value: "focus", label: "重点关系" },
  { value: "all", label: "完整子图" },
];

export function SnapshotGraph({ detail }: { detail: SnapshotDetail }) {
  const [mode, setMode] = useState<GraphMode>("focus");
  const [selection, setSelection] = useState<Selection>(null);
  const [hover, setHover] = useState<Selection>(null);
  const panZoom = usePanZoom({ center: { x: VIEW.width / 2, y: VIEW.height / 2 } });

  const normalized = useMemo(() => normalizeIds(detail.nodes, detail.edges), [detail]);
  const graph = useMemo(() => {
    const subgraph = focusSubgraph(normalized.nodes, normalized.edges, mode);
    return placeGraph(subgraph.nodes, subgraph.edges, mode);
  }, [normalized, mode]);

  const active = selection ?? hover;
  const related = useMemo(() => {
    if (!active) return null;
    const nodes = new Set<string>();
    const edges = new Set<number>();
    for (const edge of graph.edges) {
      const hit = active.kind === "node" ? edge.source === active.id || edge.target === active.id : edge.index === active.index;
      if (hit) {
        edges.add(edge.index);
        nodes.add(edge.source);
        nodes.add(edge.target);
      }
    }
    if (active.kind === "node") nodes.add(active.id);
    return { nodes, edges };
  }, [active, graph.edges]);

  const badge =
    mode === "focus"
      ? `${graph.nodes.length}/${detail.sample.node_count} 节点 · ${graph.edges.length}/${detail.sample.edge_count} 边`
      : `${graph.nodes.length} 节点 · ${graph.edges.length} 边`;

  return (
    <section className="pane snapshot-graph-pane" aria-label="快照资金网络">
      <div className="investigation-toolbar">
        <div className="account-title">
          <span className="eyebrow">画布范围</span>
          <strong>高活跃资金子图</strong>
          <span className="badge">{badge}</span>
        </div>
        <Segmented
          label="画布信息密度"
          options={MODES}
          value={mode}
          onChange={(value) => {
            setMode(value);
            setSelection(null);
            panZoom.reset();
          }}
        />
      </div>

      <div className={cx("graph-stage", panZoom.dragging && "dragging")}>
        {graph.edges.length === 0 ? <div className="graph-empty">当前快照没有可展示的资金边</div> : null}
        <svg
          ref={panZoom.svgRef}
          className="snapshot-graph"
          viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
          role="img"
          aria-label="随时间演化的有向资金图样本"
          onClick={(event) => {
            if (!(event.target as Element).closest("[data-interactive]")) setSelection(null);
          }}
          onPointerLeave={() => setHover(null)}
        >
          <defs>
            {(["plain", "risk", "selected"] as const).map((tone) => (
              <marker
                key={tone}
                id={`snap-arrow-${tone}`}
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="9"
                markerHeight="9"
                markerUnits="userSpaceOnUse"
                orient="auto"
              >
                <path d="M0,0 L10,5 L0,10 z" className={`snap-arrow-${tone}`} />
              </marker>
            ))}
          </defs>
          <g transform={panZoom.transform}>
            {graph.edges.map((edge) => (
              <EdgeShape
                key={edge.index}
                edge={edge}
                labelled={graph.labelledEdges.has(edge.index)}
                selected={selection?.kind === "edge" && selection.index === edge.index}
                state={related ? (related.edges.has(edge.index) ? "focused" : "dimmed") : "idle"}
                onHover={() => setHover({ kind: "edge", index: edge.index })}
                onSelect={() => setSelection({ kind: "edge", index: edge.index })}
              />
            ))}
            {graph.nodes.map((node) => (
              <NodeShape
                key={node.id}
                node={node}
                labelled={graph.labelledNodes.has(node.id)}
                selected={selection?.kind === "node" && selection.id === node.id}
                state={related ? (related.nodes.has(node.id) ? "focused" : "dimmed") : "idle"}
                onHover={() => setHover({ kind: "node", id: node.id })}
                onSelect={() => setSelection({ kind: "node", id: node.id })}
              />
            ))}
          </g>
        </svg>
        <div className="graph-overlay graph-overlay-top">
          <ZoomControls onZoomIn={panZoom.zoomIn} onZoomOut={panZoom.zoomOut} onReset={panZoom.reset} />
        </div>
        <div className="graph-legend" aria-label="图例">
          <span>
            <i className="legend-dot tone-suspect" />
            涉诈账户
          </span>
          <span>
            <i className="legend-dot tone-victim" />
            受害账户
          </span>
          <span>
            <i className="legend-dot tone-other" />
            其他账户
          </span>
          <span>箭头为方向 · 线宽为金额</span>
        </div>
      </div>

      <SnapshotInspector graphEdges={graph.edges} selection={selection} normalized={normalized} />
    </section>
  );
}

function EdgeShape({
  edge,
  labelled,
  selected,
  state,
  onHover,
  onSelect,
}: {
  edge: PlacedEdge;
  labelled: boolean;
  selected: boolean;
  state: "idle" | "focused" | "dimmed";
  onHover: () => void;
  onSelect: () => void;
}) {
  const marker = selected ? "selected" : edge.riskLinked ? "risk" : "plain";
  return (
    <g
      className={cx("snap-edge", edge.riskLinked && "risk-linked", selected && "is-selected", `is-${state}`)}
      data-interactive
      onPointerEnter={onHover}
      onClick={onSelect}
    >
      <path className="snap-edge-hit" d={edge.d} />
      <path className="snap-edge-line" d={edge.d} style={{ strokeWidth: edge.width }} markerEnd={`url(#snap-arrow-${marker})`} />
      <text className={cx("snap-edge-label", (labelled || state === "focused") && "visible")} x={edge.labelX} y={edge.labelY}>
        {formatCompactAmount(edge.edge.amount_abs_sum)}
      </text>
    </g>
  );
}

function NodeShape({
  node,
  labelled,
  selected,
  state,
  onHover,
  onSelect,
}: {
  node: PlacedNode;
  labelled: boolean;
  selected: boolean;
  state: "idle" | "focused" | "dimmed";
  onHover: () => void;
  onSelect: () => void;
}) {
  const glyph = node.tone === "suspect" ? "嫌" : node.tone === "victim" ? "受" : "";
  return (
    <g
      className={cx("snap-node", `tone-${node.tone}`, selected && "is-selected", `is-${state}`)}
      data-interactive
      onPointerEnter={onHover}
      onClick={onSelect}
    >
      <title>{`${node.id} · ${LABEL_TONE_NAMES[node.tone]}`}</title>
      <circle className="snap-node-halo" cx={node.x} cy={node.y} r={node.radius + 5} />
      <circle className="snap-node-core" cx={node.x} cy={node.y} r={node.radius} />
      {glyph ? (
        <text className="snap-node-glyph" x={node.x} y={node.y + 3.5}>
          {glyph}
        </text>
      ) : null}
      <text
        className={cx("snap-node-label", (labelled || state === "focused") && "visible")}
        x={node.x + node.radius + 6}
        y={node.y + 4}
      >
        {node.id}
      </text>
    </g>
  );
}

function SnapshotInspector({
  graphEdges,
  selection,
  normalized,
}: {
  graphEdges: PlacedEdge[];
  selection: Selection;
  normalized: ReturnType<typeof normalizeIds>;
}) {
  if (!selection) {
    return (
      <aside className="inspector">
        <p className="empty">悬停或点击节点、资金边，查看当前窗口内的聚合信息。</p>
      </aside>
    );
  }
  if (selection.kind === "edge") {
    const edge = graphEdges.find((item) => item.index === selection.index)?.edge;
    if (!edge) return null;
    return (
      <aside className="inspector">
        <div className="inspector-main">
          <span className="inspector-flow mono">
            {edge.payer_account_id} → {edge.payee_account_id}
          </span>
          <strong className="inspector-amount">{formatLargeAmount(edge.amount_abs_sum)}</strong>
          <span>{formatInteger(edge.transaction_count)} 笔聚合交易</span>
        </div>
        <div className="inspector-meta">
          <span>
            {formatMinute(edge.first_event_utc)} 至 {formatMinute(edge.last_event_utc)}
          </span>
        </div>
      </aside>
    );
  }
  const node = normalized.nodes.find((item) => item.account_id === selection.id);
  if (!node) return null;
  const counterparties = new Set<string>();
  for (const edge of normalized.edges) {
    if (edge.payer_account_id === node.account_id) counterparties.add(edge.payee_account_id);
    if (edge.payee_account_id === node.account_id) counterparties.add(edge.payer_account_id);
  }
  const tone = labelTone(node.label_type);
  return (
    <aside className="inspector">
      <div className="inspector-main">
        <span className="inspector-flow mono">账户 {node.account_id}</span>
        <span className={`tone-tag tone-${tone}`}>{LABEL_TONE_NAMES[tone]}</span>
        <span>{formatInteger(counterparties.size)} 个抽样对手方</span>
      </div>
      <div className="inspector-meta">
        <span>
          入 {formatInteger(node.in_transaction_count)} 笔 / {formatLargeAmount(node.in_amount_abs_sum)}
        </span>
        <span>
          出 {formatInteger(node.out_transaction_count)} 笔 / {formatLargeAmount(node.out_amount_abs_sum)}
        </span>
        <span>净流 {formatLargeAmount(node.net_flow_amount)}</span>
      </div>
    </aside>
  );
}

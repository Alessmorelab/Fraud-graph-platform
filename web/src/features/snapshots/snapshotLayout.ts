import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceRadial,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";
import type { SnapshotEdge, SnapshotNode } from "../../api/types";
import { toNumber } from "../../lib/format";
import { labelTone, type LabelTone } from "../../lib/labels";

export const VIEW = { width: 1100, height: 660 };
const FOCUS_LIMITS = { nodes: 44, edges: 70 };

export type GraphMode = "focus" | "all";

export interface PlacedNode {
  id: string;
  node: SnapshotNode;
  tone: LabelTone;
  radius: number;
  throughput: number;
  x: number;
  y: number;
}

export interface PlacedEdge {
  index: number;
  edge: SnapshotEdge;
  source: string;
  target: string;
  riskLinked: boolean;
  width: number;
  d: string;
  labelX: number;
  labelY: number;
}

export interface PlacedGraph {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  labelledNodes: Set<string>;
  labelledEdges: Set<number>;
}

/** Account IDs may arrive as numbers from Parquet; the graph keys on strings. */
export function normalizeIds(nodes: SnapshotNode[], edges: SnapshotEdge[]) {
  return {
    nodes: nodes.map((node) => ({ ...node, account_id: String(node.account_id) })),
    edges: edges.map((edge) => ({
      ...edge,
      payer_account_id: String(edge.payer_account_id),
      payee_account_id: String(edge.payee_account_id),
    })),
  };
}

const throughputOf = (node: SnapshotNode) => toNumber(node.in_amount_abs_sum) + toNumber(node.out_amount_abs_sum);
const edgeRank = (edge: SnapshotEdge) => toNumber(edge.amount_abs_sum) + edge.transaction_count * 1000;

/**
 * "Key relationships" view: keep every labelled (suspect / victim) account with its
 * strongest edge, then fill the remaining budget with the heaviest edges.
 */
export function focusSubgraph(nodes: SnapshotNode[], edges: SnapshotEdge[], mode: GraphMode) {
  const indexed = edges.map((edge, index) => ({ edge, index }));
  if (mode === "all") return { nodes, edges: indexed };

  const riskIds = new Set(nodes.filter((node) => labelTone(node.label_type) !== "other").map((node) => node.account_id));
  const selectedIds = new Set(riskIds);
  const chosen: typeof indexed = [];
  const chosenIndexes = new Set<number>();
  const ranked = [...indexed].sort((a, b) => edgeRank(b.edge) - edgeRank(a.edge));

  const add = (item: (typeof indexed)[number]) => {
    if (chosenIndexes.has(item.index) || chosen.length >= FOCUS_LIMITS.edges) return;
    const missing = new Set(
      [item.edge.payer_account_id, item.edge.payee_account_id].filter((id) => !selectedIds.has(id)),
    );
    if (selectedIds.size + missing.size > FOCUS_LIMITS.nodes) return;
    missing.forEach((id) => selectedIds.add(id));
    chosenIndexes.add(item.index);
    chosen.push(item);
  };

  for (const id of riskIds) {
    const strongest = ranked.find((item) => item.edge.payer_account_id === id || item.edge.payee_account_id === id);
    if (strongest) add(strongest);
  }
  ranked
    .filter((item) => riskIds.has(item.edge.payer_account_id) || riskIds.has(item.edge.payee_account_id))
    .forEach(add);
  ranked.forEach(add);

  return { nodes: nodes.filter((node) => selectedIds.has(node.account_id)), edges: chosen };
}

interface SimNode extends SimulationNodeDatum {
  id: string;
  tone: LabelTone;
  radius: number;
}

export function placeGraph(nodes: SnapshotNode[], edges: Array<{ edge: SnapshotEdge; index: number }>, mode: GraphMode): PlacedGraph {
  const maxThroughput = Math.max(1, ...nodes.map(throughputOf));
  const radiusOf = (node: SnapshotNode) => 7 + (Math.log1p(throughputOf(node)) / Math.log1p(maxThroughput)) * 11;

  // Seed deterministically by tone so the same snapshot always looks the same.
  const ordered = [...nodes].sort((a, b) => {
    const order = { suspect: 0, victim: 1, other: 2 } as const;
    return order[labelTone(a.label_type)] - order[labelTone(b.label_type)] || throughputOf(b) - throughputOf(a);
  });
  const simNodes: SimNode[] = ordered.map((node, index) => {
    const tone = labelTone(node.label_type);
    const angle = index * 2.399963229728653;
    const ring = tone === "suspect" ? 60 : tone === "victim" ? 170 : 260;
    return {
      id: node.account_id,
      tone,
      radius: radiusOf(node),
      x: VIEW.width / 2 + Math.cos(angle) * ring * 1.4,
      y: VIEW.height / 2 + Math.sin(angle) * ring,
    };
  });
  const ids = new Set(simNodes.map((node) => node.id));
  const links: Array<SimulationLinkDatum<SimNode>> = edges
    .filter(({ edge }) => edge.payer_account_id !== edge.payee_account_id)
    .filter(({ edge }) => ids.has(edge.payer_account_id) && ids.has(edge.payee_account_id))
    .map(({ edge }) => ({ source: edge.payer_account_id, target: edge.payee_account_id }));

  const simulation = forceSimulation(simNodes)
    .force(
      "link",
      forceLink<SimNode, SimulationLinkDatum<SimNode>>(links)
        .id((node) => node.id)
        .distance(105)
        .strength(0.35),
    )
    .force("charge", forceManyBody<SimNode>().strength(-220).distanceMax(420))
    .force("collide", forceCollide<SimNode>((node) => node.radius + 9))
    .force(
      "radial",
      forceRadial<SimNode>((node) => (node.tone === "suspect" ? 40 : node.tone === "victim" ? 150 : 250), VIEW.width / 2, VIEW.height / 2).strength(0.06),
    )
    .force("x", forceX<SimNode>(VIEW.width / 2).strength(0.03))
    .force("y", forceY<SimNode>(VIEW.height / 2).strength(0.05))
    .stop();
  simulation.tick(260);

  const byId = new Map(ordered.map((node) => [node.account_id, node]));
  const placed = new Map<string, PlacedNode>();
  for (const sim of simNodes) {
    const node = byId.get(sim.id);
    if (!node) continue;
    placed.set(sim.id, {
      id: sim.id,
      node,
      tone: sim.tone,
      radius: sim.radius,
      throughput: throughputOf(node),
      x: clamp(sim.x ?? VIEW.width / 2, 50, VIEW.width - 80),
      y: clamp(sim.y ?? VIEW.height / 2, 40, VIEW.height - 40),
    });
  }

  const maxAmount = Math.max(1, ...edges.map(({ edge }) => toNumber(edge.amount_abs_sum)));
  const pairs = new Set(edges.map(({ edge }) => `${edge.payer_account_id}|${edge.payee_account_id}`));
  const placedEdges: PlacedEdge[] = [];
  for (const { edge, index } of edges) {
    const from = placed.get(edge.payer_account_id);
    const to = placed.get(edge.payee_account_id);
    if (!from || !to) continue;
    const curved = pairs.has(`${edge.payee_account_id}|${edge.payer_account_id}`);
    placedEdges.push({
      index,
      edge,
      source: from.id,
      target: to.id,
      riskLinked: from.tone !== "other" || to.tone !== "other",
      width: 0.9 + (Math.log1p(toNumber(edge.amount_abs_sum)) / Math.log1p(maxAmount)) * 3.3,
      ...edgePath(from, to, curved),
    });
  }

  const labelledNodes = new Set(
    [...placed.values()]
      .sort((a, b) => b.throughput - a.throughput)
      .slice(0, mode === "focus" ? 8 : 5)
      .map((node) => node.id),
  );
  for (const node of placed.values()) if (node.tone === "suspect") labelledNodes.add(node.id);
  const labelledEdges = new Set(
    [...placedEdges]
      .sort((a, b) => edgeRank(b.edge) - edgeRank(a.edge))
      .slice(0, mode === "focus" ? 6 : 3)
      .map((edge) => edge.index),
  );

  return { nodes: [...placed.values()], edges: placedEdges, labelledNodes, labelledEdges };
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function edgePath(from: PlacedNode, to: PlacedNode, curved: boolean) {
  if (from === to) {
    const r = from.radius + 14;
    return {
      d: `M ${from.x} ${from.y - r / 2} C ${from.x + r * 2} ${from.y - r * 2}, ${from.x + r * 2} ${from.y + r * 2}, ${from.x} ${from.y + r / 2}`,
      labelX: from.x + r * 1.75,
      labelY: from.y - r * 1.25,
    };
  }
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  const x1 = from.x + (dx / length) * (from.radius + 2);
  const y1 = from.y + (dy / length) * (from.radius + 2);
  const x2 = to.x - (dx / length) * (to.radius + 7);
  const y2 = to.y - (dy / length) * (to.radius + 7);
  const bend = curved ? 24 : 0;
  const cx = (x1 + x2) / 2 + (-dy / length) * bend;
  const cy = (y1 + y2) / 2 + (dx / length) * bend;
  const f = (value: number) => value.toFixed(1);
  return {
    d: `M ${f(x1)} ${f(y1)} Q ${f(cx)} ${f(cy)} ${f(x2)} ${f(y2)}`,
    labelX: (x1 + 2 * cx + x2) / 4,
    labelY: (y1 + 2 * cy + y2) / 4 - 5,
  };
}

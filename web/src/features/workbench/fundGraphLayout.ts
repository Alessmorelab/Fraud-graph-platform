import type { PathDirection, PathStep, SuspiciousPath } from "../../api/types";
import { toNumber } from "../../lib/format";

// Layered fund-flow layout: money moves left to right. Accounts that send money
// towards the root sit in columns to its left (by hop distance), accounts that
// receive money from it sit to its right. All transactions between the same
// ordered pair of accounts are drawn as one edge.

export type FlowDirection = PathDirection | "both";

export interface FundNode {
  id: string;
  root: boolean;
  column: number;
  hop: number;
  direction: FlowDirection | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FundEdge {
  key: string;
  payer: string;
  payee: string;
  steps: PathStep[];
  direction: FlowDirection;
  pathIds: string[];
  totalAmount: number;
  d: string;
  labelX: number;
  labelY: number;
}

export interface FundGraph {
  nodes: FundNode[];
  edges: FundEdge[];
  viewBox: { x: number; y: number; width: number; height: number };
}

export const pairKey = (payer: string, payee: string) => `${payer}→${payee}`;

const COLUMN_GAP = 268;
const ROW_GAP = 82;
const ROOT_SIZE = { width: 200, height: 64 };
const NODE_SIZE = { width: 176, height: 56 };
const MIN_VIEW = { width: 860, height: 470 };
const PADDING = { x: 56, y: 60 };

interface Placement {
  side: -1 | 1;
  hop: number;
  directions: Set<PathDirection>;
}

function merge(direction: Set<PathDirection>): FlowDirection | null {
  if (direction.size === 0) return null;
  if (direction.size > 1) return "both";
  return direction.has("incoming") ? "incoming" : "outgoing";
}

export function layoutFundGraph(paths: SuspiciousPath[], rootId: string): FundGraph {
  const placements = new Map<string, Placement>();
  const edgeSteps = new Map<string, { payer: string; payee: string; steps: Map<string, PathStep>; directions: Set<PathDirection>; pathIds: Set<string> }>();

  const place = (id: string, side: -1 | 1, hop: number, direction: PathDirection) => {
    if (id === rootId) return;
    const current = placements.get(id);
    if (!current) {
      placements.set(id, { side, hop, directions: new Set([direction]) });
      return;
    }
    current.directions.add(direction);
    if (hop < current.hop) {
      current.hop = hop;
      current.side = side;
    }
  };

  for (const path of paths) {
    const count = path.steps.length;
    path.steps.forEach((step, index) => {
      if (path.direction === "outgoing") {
        place(step.payer_account_id, 1, index, "outgoing");
        place(step.payee_account_id, 1, index + 1, "outgoing");
      } else {
        place(step.payee_account_id, -1, count - 1 - index, "incoming");
        place(step.payer_account_id, -1, count - index, "incoming");
      }
      if (step.payer_account_id === step.payee_account_id) return;
      const key = pairKey(step.payer_account_id, step.payee_account_id);
      let edge = edgeSteps.get(key);
      if (!edge) {
        edge = {
          payer: step.payer_account_id,
          payee: step.payee_account_id,
          steps: new Map(),
          directions: new Set(),
          pathIds: new Set(),
        };
        edgeSteps.set(key, edge);
      }
      edge.steps.set(step.transaction_id, step);
      edge.directions.add(path.direction);
      edge.pathIds.add(path.path_id);
    });
  }

  // ----- columns
  const columnOf = (id: string) => {
    if (id === rootId) return 0;
    const placement = placements.get(id);
    return placement ? placement.side * Math.max(1, placement.hop) : 0;
  };
  const columns = new Map<number, string[]>([[0, [rootId]]]);
  for (const id of placements.keys()) {
    const column = columnOf(id);
    const members = columns.get(column) ?? [];
    members.push(id);
    columns.set(column, members);
  }

  // Neighbours for barycentric ordering (undirected).
  const neighbours = new Map<string, Set<string>>();
  for (const edge of edgeSteps.values()) {
    for (const [a, b] of [
      [edge.payer, edge.payee],
      [edge.payee, edge.payer],
    ] as const) {
      const set = neighbours.get(a) ?? new Set<string>();
      set.add(b);
      neighbours.set(a, set);
    }
  }

  const rowIndex = new Map<string, number>([[rootId, 0]]);
  const orderColumn = (column: number) => {
    const members = columns.get(column);
    if (!members) return;
    const inner = column - Math.sign(column);
    const score = (id: string) => {
      const rows = [...(neighbours.get(id) ?? [])]
        .filter((other) => columnOf(other) === inner && rowIndex.has(other))
        .map((other) => rowIndex.get(other) ?? 0);
      return rows.length ? rows.reduce((sum, value) => sum + value, 0) / rows.length : 0;
    };
    members.sort((a, b) => score(a) - score(b) || a.localeCompare(b));
    const offset = (members.length - 1) / 2;
    members.forEach((id, index) => rowIndex.set(id, index - offset));
  };
  const keys = [...columns.keys()];
  const maxLeft = Math.min(0, ...keys);
  const maxRight = Math.max(0, ...keys);
  for (let column = 1; column <= maxRight; column += 1) orderColumn(column);
  for (let column = -1; column >= maxLeft; column -= 1) orderColumn(column);

  // ----- nodes
  const nodes: FundNode[] = [];
  for (const [column, members] of columns) {
    for (const id of members) {
      const root = id === rootId;
      const size = root ? ROOT_SIZE : NODE_SIZE;
      const placement = placements.get(id);
      nodes.push({
        id,
        root,
        column,
        hop: root ? 0 : (placement?.hop ?? 0),
        direction: placement ? merge(placement.directions) : null,
        x: column * COLUMN_GAP,
        y: (rowIndex.get(id) ?? 0) * ROW_GAP,
        width: size.width,
        height: size.height,
      });
    }
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));

  // ----- edges
  const edges: FundEdge[] = [];
  for (const [key, edge] of edgeSteps) {
    const source = byId.get(edge.payer);
    const target = byId.get(edge.payee);
    if (!source || !target) continue;
    const reverse = edgeSteps.has(pairKey(edge.payee, edge.payer));
    const geometry = edgeGeometry(source, target, reverse);
    const steps = [...edge.steps.values()].sort((a, b) =>
      a.event_time_utc.localeCompare(b.event_time_utc),
    );
    edges.push({
      key,
      payer: edge.payer,
      payee: edge.payee,
      steps,
      direction: merge(edge.directions) ?? "outgoing",
      pathIds: [...edge.pathIds],
      totalAmount: steps.reduce((sum, step) => sum + toNumber(step.amount), 0),
      ...geometry,
    });
  }

  // ----- view box, never smaller than MIN_VIEW so tiny graphs are not blown up
  const minX = Math.min(...nodes.map((node) => node.x - node.width / 2)) - PADDING.x;
  const maxX = Math.max(...nodes.map((node) => node.x + node.width / 2)) + PADDING.x;
  const minY = Math.min(...nodes.map((node) => node.y - node.height / 2)) - PADDING.y;
  const maxY = Math.max(...nodes.map((node) => node.y + node.height / 2)) + PADDING.y;
  const width = Math.max(MIN_VIEW.width, maxX - minX);
  const height = Math.max(MIN_VIEW.height, maxY - minY);
  return {
    nodes,
    edges,
    viewBox: { x: (minX + maxX) / 2 - width / 2, y: (minY + maxY) / 2 - height / 2, width, height },
  };
}

function edgeGeometry(
  source: FundNode,
  target: FundNode,
  hasReverse: boolean,
): Pick<FundEdge, "d" | "labelX" | "labelY"> {
  // Opposite edges between the same two accounts are nudged apart vertically.
  const nudge = hasReverse ? (source.id < target.id ? -9 : 9) : 0;
  let x1: number;
  let y1: number;
  let x2: number;
  let y2: number;
  let c1x: number;
  let c1y: number;
  let c2x: number;
  let c2y: number;

  if (source.column < target.column) {
    x1 = source.x + source.width / 2;
    x2 = target.x - target.width / 2 - 6;
    y1 = source.y + nudge;
    y2 = target.y + nudge;
    const bend = (x2 - x1) * 0.45;
    c1x = x1 + bend;
    c1y = y1;
    c2x = x2 - bend;
    c2y = y2;
  } else if (source.column > target.column) {
    // Money flowing back towards the left: route the curve below both nodes.
    x1 = source.x - source.width / 2;
    x2 = target.x + target.width / 2 + 6;
    y1 = source.y + source.height / 4 + nudge;
    y2 = target.y + target.height / 4 + nudge;
    const drop = 70 + Math.abs(x1 - x2) * 0.08;
    c1x = x1 - 60;
    c1y = Math.max(y1, y2) + drop;
    c2x = x2 + 60;
    c2y = Math.max(y1, y2) + drop;
  } else {
    // Same column: arc out to the right.
    const sign = target.y > source.y ? 1 : -1;
    x1 = source.x + source.width / 2;
    x2 = target.x + target.width / 2 + 6;
    y1 = source.y + sign * 8 + nudge;
    y2 = target.y - sign * 8 + nudge;
    const reach = 60 + Math.abs(y2 - y1) * 0.35;
    c1x = x1 + reach;
    c1y = y1;
    c2x = x2 + reach;
    c2y = y2;
  }

  // Point at t = 0.5 on the cubic Bézier for the label.
  const labelX = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
  const labelY = 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2;
  const f = (value: number) => value.toFixed(1);
  return {
    d: `M ${f(x1)} ${f(y1)} C ${f(c1x)} ${f(c1y)}, ${f(c2x)} ${f(c2y)}, ${f(x2)} ${f(y2)}`,
    labelX,
    labelY: labelY - 7,
  };
}

import { Graph, layout } from "@dagrejs/dagre";
import type { Plan } from "@planner/schema";

export type Point = { x: number; y: number };
export type Positions = Record<string, Point>;

/** Size of a collapsed node. Must match the card in PlanNodeCard. */
export const NODE_WIDTH = 320;
export const NODE_HEIGHT = 82;

const NORMAL_GAP = 80;
const SMALLEST_GAP = 24;

// canvas.VIEW.2
/**
 * Moves nodes down on screen so an expanded node never covers another one.
 * Only what is shown changes: saved positions stay as they are, so collapsing
 * the node puts everything back.
 */
export function makeRoom(
  positions: Positions,
  heights: Record<string, number>,
): Positions {
  const order = Object.entries(positions).sort(
    ([, a], [, b]) => a.y - b.y || a.x - b.x,
  );
  const placed: { x: number; savedBottom: number; bottom: number }[] = [];
  const result: Positions = {};
  for (const [id, { x, y }] of order) {
    let top = y;
    for (const above of placed) {
      const sameColumn = Math.abs(above.x - x) < NODE_WIDTH + SMALLEST_GAP;
      if (!sameColumn) continue;
      const gap = Math.min(
        NORMAL_GAP,
        Math.max(SMALLEST_GAP, y - above.savedBottom),
      );
      top = Math.max(top, above.bottom + gap);
    }
    result[id] = { x, y: top };
    placed.push({
      x,
      savedBottom: y + NODE_HEIGHT,
      bottom: top + (heights[id] ?? NODE_HEIGHT),
    });
  }
  return result;
}

// canvas.VIEW.3
/** Places every node from top to bottom, following the links. */
export function autoLayout(plan: Pick<Plan, "nodes" | "links">): Positions {
  const graph = new Graph({ multigraph: true });
  graph.setGraph({ rankdir: "TB", nodesep: 60, ranksep: 70 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const node of plan.nodes) {
    graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const link of plan.links) {
    const width = Math.min(224, link.label.length * 7 + 16);
    graph.setEdge(
      link.from,
      link.to,
      { width, height: 24, labelpos: "c" },
      link.id,
    );
  }
  layout(graph);
  return Object.fromEntries(
    plan.nodes.map(({ id }) => {
      // Dagre gives the centre of each node. The canvas uses the top left.
      const { x = 0, y = 0 } = graph.node(id);
      return [
        id,
        {
          x: Math.round(x - NODE_WIDTH / 2),
          y: Math.round(y - NODE_HEIGHT / 2),
        },
      ];
    }),
  );
}

/** Uses saved positions, and automatic ones for nodes that have none. */
export function positionsOf(plan: Plan): Positions {
  const missing = plan.nodes.some((node) => !plan.layout[node.id]);
  const automatic = missing ? autoLayout(plan) : {};
  const saved = plan.nodes.flatMap(({ id }) => plan.layout[id] ?? []);
  if (missing && saved.length > 0) {
    // New nodes go below the ones a person placed, so none are covered.
    const added = plan.nodes.filter(({ id }) => !plan.layout[id]);
    const top = Math.min(...added.map(({ id }) => automatic[id]?.y ?? 0));
    const bottom = Math.max(...saved.map(({ y }) => y));
    const shift = bottom + NODE_HEIGHT + NORMAL_GAP - top;
    for (const { id } of added) {
      const at = automatic[id];
      if (at) automatic[id] = { x: at.x, y: at.y + shift };
    }
  }
  return Object.fromEntries(
    plan.nodes.map(({ id }) => [
      id,
      plan.layout[id] ?? automatic[id] ?? { x: 0, y: 0 },
    ]),
  );
}

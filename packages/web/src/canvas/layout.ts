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

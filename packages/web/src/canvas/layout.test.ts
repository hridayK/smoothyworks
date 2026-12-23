import { parsePlan } from "@planner/schema";
import { expect, test } from "vitest";
import { largePlan } from "../../../../tests/largePlan.ts";
import {
  makeRoom,
  NODE_HEIGHT,
  NODE_WIDTH,
  type Positions,
  positionsOf,
} from "./layout.ts";

const column = { a: { x: 0, y: 0 }, b: { x: 0, y: 180 }, c: { x: 0, y: 360 } };

test("canvas.VIEW.2: collapsed nodes stay at their saved positions", () => {
  expect(makeRoom(column, {})).toEqual(column);
});

test("canvas.VIEW.2: an expanded node pushes the nodes below it down", () => {
  const shown = makeRoom(column, { a: 500 });
  expect(shown.a).toEqual(column.a);
  expect(shown.b?.y).toBe(580);
  expect(shown.c?.y).toBe(580 + NODE_HEIGHT + 80);
});

test("canvas.VIEW.2: nodes in another column do not move", () => {
  const beside = { x: NODE_WIDTH + 100, y: 180 };
  expect(makeRoom({ ...column, beside }, { a: 500 }).beside).toEqual(beside);
});

test("canvas.VIEW.2: nodes saved on top of each other are separated", () => {
  const shown = makeRoom({ a: { x: 0, y: 0 }, b: { x: 20, y: 10 } }, {});
  expect(shown.b?.y).toBe(NODE_HEIGHT + 24);
});

function overlapping(positions: Positions): string[] {
  const all = Object.entries(positions);
  return all.flatMap(([a, p], index) =>
    all
      .slice(index + 1)
      .filter(
        ([, q]) =>
          Math.abs(p.x - q.x) < NODE_WIDTH && Math.abs(p.y - q.y) < NODE_HEIGHT,
      )
      .map(([b]) => `${a} and ${b}`),
  );
}

test("canvas.VIEW.3: a generated 40-node plan has no overlaps", () => {
  const plan = largePlan(40);
  expect(parsePlan(plan).ok).toBe(true);
  const positions = positionsOf(plan);
  expect(Object.keys(positions)).toHaveLength(40);
  expect(overlapping(positions)).toEqual([]);
});

test("canvas.VIEW.3: saved positions are kept", () => {
  const plan = { ...largePlan(5), layout: { n2: { x: 5000, y: 7 } } };
  expect(positionsOf(plan).n2).toEqual({ x: 5000, y: 7 });
});

test("canvas.VIEW.3: links in a circle do not break the layout", () => {
  const plan = largePlan(3);
  plan.links.push({ id: "back", from: "n2", to: "n0", label: "" });
  plan.links.push({ id: "self", from: "n1", to: "n1", label: "" });
  expect(overlapping(positionsOf(plan))).toEqual([]);
});

test("mcp.TOOLS.1: nodes an agent adds do not cover the ones already placed", () => {
  const node = (id: string) => ({
    id,
    type: "other" as const,
    title: id,
    description: "",
  });
  const plan = {
    schemaVersion: 1 as const,
    project: "p",
    feature: "f",
    title: "",
    summary: "",
    nodes: ["a", "b", "c"].map(node),
    links: [{ id: "l", from: "b", to: "c", label: "" }],
    steps: [],
    decisions: [],
    layout: { a: { x: 0, y: 0 } },
  };
  const { a, b, c } = positionsOf(plan);
  expect(a).toEqual({ x: 0, y: 0 });
  expect(b?.y).toBeGreaterThan(NODE_HEIGHT);
  expect(c?.y).toBeGreaterThan((b?.y ?? 0) + NODE_HEIGHT);
});

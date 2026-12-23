import { expect, test } from "vitest";
import { makeRoom, NODE_HEIGHT, NODE_WIDTH } from "./layout.ts";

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

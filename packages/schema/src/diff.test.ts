import { expect, test } from "vitest";
import { diffPlans, mergePlans } from "./diff.ts";
import { type Plan, parsePlan } from "./plan.ts";

const node = (id: string, title = id) => ({
  id,
  type: "api" as const,
  title,
  description: "",
});
const step = (number: number, text: string, nodeId = "a") => ({
  id: `f.X.${number}`,
  nodeId,
  text,
  retired: false,
});
const before: Plan = {
  schemaVersion: 1,
  project: "p",
  feature: "f",
  title: "T",
  summary: "",
  nodes: [node("a"), node("b")],
  links: [{ id: "ab", from: "a", to: "b", label: "calls" }],
  steps: [step(1, "One"), step(2, "Two"), step(3, "Three", "b")],
  decisions: [{ id: "d", choice: "Kafka", reason: "Order", rejected: [] }],
  layout: { a: { x: 0, y: 0 }, b: { x: 0, y: 200 } },
};
const short = (after: Plan) =>
  diffPlans(before, after).map(({ kind, id, change }) => [kind, id, change]);

test("approve.DIFF.1: a renamed step is changed, not removed and added", () => {
  const after = {
    ...before,
    steps: [step(1, "New words"), ...before.steps.slice(1)],
  };
  expect(diffPlans(before, after)).toEqual([
    {
      kind: "step",
      id: "f.X.1",
      change: "changed",
      label: "New words",
      fields: [{ name: "Text", before: "One", after: "New words" }],
    },
  ]);
});

test("approve.DIFF.1: added, removed and changed items of every kind are listed", () => {
  const after: Plan = {
    ...before,
    title: "New title",
    nodes: [node("a", "Renamed"), node("c")],
    links: [{ id: "ac", from: "a", to: "c", label: "" }],
    steps: [
      step(1, "One", "c"),
      { ...step(2, "Two"), retired: true },
      { ...step(3, "Three"), nodeId: null, retired: true },
      step(4, "Four"),
    ],
    decisions: [{ id: "d", choice: "Redis", reason: "Order", rejected: [] }],
  };
  expect(short(after)).toEqual([
    ["plan", "f", "changed"],
    ["node", "a", "changed"],
    ["node", "c", "added"],
    ["node", "b", "removed"],
    ["link", "ac", "added"],
    ["link", "ab", "removed"],
    ["step", "f.X.1", "changed"],
    ["step", "f.X.4", "added"],
    ["step", "f.X.2", "removed"],
    ["step", "f.X.3", "removed"],
    ["decision", "d", "changed"],
  ]);
  const merged = mergePlans(before, after);
  expect(parsePlan(merged).ok).toBe(true);
  expect(merged.nodes.map(({ id }) => id)).toEqual(["a", "c", "b"]);
  expect(merged.steps.find(({ id }) => id === "f.X.3")?.nodeId).toBe("b");
});

test("approve.DIFF.1: moving a node is not a difference", () => {
  expect(short({ ...before, layout: { a: { x: 5, y: 5 } } })).toEqual([]);
});

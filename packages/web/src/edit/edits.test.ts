import { type Plan, parsePlan } from "@planner/schema";
import { expect, test } from "vitest";
import example from "../../../../examples/notifications.json";
import { largePlan } from "../../../../tests/largePlan.ts";
import * as edits from "./edits.ts";
import { record, redo, startHistory, undo } from "./history.ts";

const parsed = parsePlan(example);
if (!parsed.ok) throw new Error("The example is not valid");
const plan = parsed.plan;

const changes: [string, (plan: Plan) => Plan][] = [
  ["add a node", (p) => edits.addNode(p, "new", { x: 1.4, y: 2.6 })],
  ["move a node", (p) => edits.moveNode(p, "api", { x: 900, y: 40 })],
  [
    "edit a node",
    (p) => edits.updateNode(p, "topic", { title: "Events", type: "job" }),
  ],
  ["connect nodes", (p) => edits.addLink(p, "new-link", "channels", "api")],
  ["edit a link", (p) => edits.updateLink(p, "api-topic", { label: "sends" })],
  ["delete a link", (p) => edits.deleteLink(p, "topic-consumer")],
  ["delete a node", (p) => edits.deleteNode(p, "consumer")],
  ["add a step", (p) => edits.addStep(p, "api", "ACCESS", "Log each call.")],
  ["edit a step", (p) => edits.updateStep(p, "notifications.QUEUE.1", "New")],
  ["retire a step", (p) => edits.retireStep(p, "notifications.QUEUE.2")],
];

test.each(changes)(
  "canvas.EDIT.1: %s gives a valid plan and can be undone and redone",
  (_, change) => {
    const before = structuredClone(plan);
    const after = change(plan);
    expect(after).not.toEqual(before);
    expect(parsePlan(after)).toEqual({ ok: true, plan: after });
    const history = record(startHistory(plan), after);
    expect(undo(history).present).toEqual(before);
    expect(redo(undo(history)).present).toEqual(after);
    expect(plan).toEqual(before);
  },
);

test("canvas.EDIT.1: a run of every edit can be undone back to the start", () => {
  let history = startHistory(plan);
  const seen = [plan];
  for (const [, change] of changes) {
    history = record(history, change(history.present));
    seen.push(history.present);
    expect(parsePlan(history.present).ok).toBe(true);
  }
  for (const expected of seen.slice(0, -1).reverse()) {
    history = undo(history);
    expect(history.present).toEqual(expected);
  }
  expect(undo(history)).toBe(history);
});

test("canvas.EDIT.1: deleting a node removes its links and retires its steps", () => {
  const after = edits.deleteNode(plan, "consumer");
  expect(after.links.map((link) => link.id)).toEqual(["api-topic"]);
  expect(after.steps).toHaveLength(plan.steps.length);
  const step = after.steps.find(({ id }) => id === "notifications.RULES.1");
  expect(step).toMatchObject({ nodeId: null, retired: true });
});

test("canvas.EDIT.1: a node cannot link to itself or twice to the same node", () => {
  expect(edits.addLink(plan, "x", "api", "api")).toBe(plan);
  expect(edits.addLink(plan, "x", "api", "topic")).toBe(plan);
});

test("canvas.EDIT.1: moving one node of an unsaved layout keeps the others still", () => {
  const large = largePlan(10);
  const after = edits.moveNode(large, "n3", { x: 0, y: 5000 });
  expect(Object.keys(after.layout)).toHaveLength(10);
});

test("canvas.EDIT.2: retiring step 2 and adding another produces step 3", () => {
  const retired = edits.retireStep(plan, "notifications.QUEUE.2");
  const after = edits.addStep(retired, "topic", "QUEUE", "Compress messages.");
  expect(after.steps.at(-1)?.id).toBe("notifications.QUEUE.3");
});

test("canvas.EDIT.2: IDs of a deleted node's steps are never suggested again", () => {
  const after = edits.deleteNode(plan, "consumer");
  expect(edits.nextStepId(after, "RULES")).toBe("notifications.RULES.3");
  expect(edits.nextStepId(after, "BRAND_NEW")).toBe(
    "notifications.BRAND_NEW.1",
  );
});

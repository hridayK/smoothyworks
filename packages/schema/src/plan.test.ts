import { describe, expect, test } from "vitest";
import { type Plan, parsePlan } from "./plan.ts";

function plan(changes: Partial<Plan> = {}): Plan {
  return {
    schemaVersion: 1,
    project: "p1",
    feature: "orders",
    title: "Orders",
    summary: "",
    nodes: [
      { id: "a", type: "api", title: "API", description: "" },
      { id: "b", type: "database", title: "Database", description: "" },
    ],
    links: [{ id: "l1", from: "a", to: "b", label: "saves" }],
    steps: [{ id: "orders.SAVE.1", nodeId: "a", text: "Save", retired: false }],
    decisions: [],
    layout: {},
    ...changes,
  };
}

function errors(input: unknown) {
  const result = parsePlan(input);
  return result.ok ? [] : result.errors;
}

const step = { id: "orders.SAVE.1", nodeId: "a", text: "", retired: false };

describe("schema.PLAN.1", () => {
  test("schema.PLAN.1: a valid plan is returned unchanged", () => {
    expect(parsePlan(plan())).toEqual({ ok: true, plan: plan() });
  });

  test("schema.PLAN.1: rejects links to missing nodes, at either end", () => {
    const links = [{ id: "l1", from: "x", to: "y", label: "" }];
    expect(errors(plan({ links }))).toEqual([
      {
        path: "links.0.from",
        message: 'Link "l1" points to a missing node, "x".',
      },
      {
        path: "links.0.to",
        message: 'Link "l1" points to a missing node, "y".',
      },
    ]);
  });

  test("schema.PLAN.1: rejects steps on missing nodes", () => {
    expect(errors(plan({ steps: [{ ...step, nodeId: "x" }] }))).toEqual([
      {
        path: "steps.0.nodeId",
        message: 'Step "orders.SAVE.1" is on a missing node, "x".',
      },
    ]);
  });

  test("schema.PLAN.1: rejects duplicate IDs in every list", () => {
    const base = plan();
    const decision = { id: "d1", choice: "", reason: "", rejected: [] };
    const doubled = plan({
      nodes: [...base.nodes, ...base.nodes.slice(0, 1)],
      links: [...base.links, ...base.links],
      steps: [step, step],
      decisions: [decision, decision],
    });
    expect(errors(doubled)).toEqual([
      { path: "nodes.2.id", message: 'The ID "a" is used twice.' },
      { path: "links.1.id", message: 'The ID "l1" is used twice.' },
      { path: "steps.1.id", message: 'The ID "orders.SAVE.1" is used twice.' },
      { path: "decisions.1.id", message: 'The ID "d1" is used twice.' },
    ]);
  });

  test("schema.PLAN.1: rejects step IDs from another feature", () => {
    expect(
      errors(plan({ steps: [{ ...step, id: "billing.SAVE.1" }] })),
    ).toEqual([
      {
        path: "steps.0.id",
        message:
          'Step "billing.SAVE.1" must start with the plan\'s feature, "orders".',
      },
    ]);
  });

  test("schema.PLAN.1: only a retired step can have no node", () => {
    const loose = { ...step, nodeId: null };
    expect(errors(plan({ steps: [{ ...loose, retired: true }] }))).toEqual([]);
    expect(errors(plan({ steps: [loose] }))[0]?.message).toContain(
      "Only a retired step",
    );
  });

  test.each(["orders.save.1", "orders.SAVE.0", "orders.SAVE", "Orders.SAVE.1"])(
    "schema.PLAN.1: rejects the malformed step ID %s",
    (id) => {
      expect(errors(plan({ steps: [{ ...step, id }] }))).toEqual([
        {
          path: "steps.0.id",
          message: 'A step ID must look like "notifications.ACCESS.1".',
        },
      ]);
    },
  );
});

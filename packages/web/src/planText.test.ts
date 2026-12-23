import { parsePlan } from "@planner/schema";
import { expect, test } from "vitest";
import example from "../../../examples/notifications.json";
import { retireStep } from "./edit/edits.ts";
import { planText } from "./planText.ts";

test("canvas.TEXT.1: the text has every node, link, step and decision", () => {
  const parsed = parsePlan(example);
  if (!parsed.ok) throw new Error("The example is not valid");
  const text = planText(retireStep(parsed.plan, "notifications.RULES.2"));
  const expected = [
    ...example.nodes.flatMap((node) => [node.title, node.description]),
    ...example.links.map((link) => link.label),
    ...example.steps.map((step) => `${step.id}: ${step.text}`),
    ...example.decisions.flatMap((decision) => [
      decision.choice,
      decision.reason,
      ...decision.rejected.flatMap(({ option, why }) => [option, why]),
    ]),
  ];
  for (const part of expected) expect(text).toContain(part);
});

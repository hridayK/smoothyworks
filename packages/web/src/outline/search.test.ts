import { expect, test } from "vitest";
import { largePlan } from "../../../../tests/largePlan.ts";
import { searchOutline } from "./search.ts";

const plan = largePlan(40);

test("canvas.OUTLINE.1: an empty search lists every node and step", () => {
  const groups = searchOutline(plan, " ");
  expect(groups).toHaveLength(40);
  expect(groups.flatMap((group) => group.steps)).toHaveLength(120);
});

test("canvas.OUTLINE.1: finds a step by ID, ignoring case", () => {
  const groups = searchOutline(plan, "large.part27.2");
  expect(groups).toHaveLength(1);
  expect(groups[0]?.nodeMatches).toBe(false);
  expect(groups[0]?.steps.map((step) => step.id)).toEqual(["large.PART27.2"]);
});

test("canvas.OUTLINE.1: finds a step by words in any order", () => {
  const steps = searchOutline(plan, "case 3 component 31").flatMap(
    (group) => group.steps,
  );
  expect(steps.map((step) => step.id)).toContain("large.PART31.3");
  expect(searchOutline(plan, "nothing like this")).toEqual([]);
});

import { expect, test } from "vitest";
import { contentHash } from "./hash.ts";
import type { Plan } from "./plan.ts";

const plan: Plan = {
  schemaVersion: 1,
  project: "p",
  feature: "f",
  title: "T",
  summary: "",
  nodes: [{ id: "a", type: "api", title: "A", description: "" }],
  links: [],
  steps: [{ id: "f.X.1", nodeId: "a", text: "Do it", retired: false }],
  decisions: [],
  layout: {},
};

test("server.API.1: the content hash ignores layout and key order only", async () => {
  const hash = await contentHash(plan);
  expect(hash).toMatch(/^[0-9a-f]{64}$/);
  expect(await contentHash({ ...plan, layout: { a: { x: 1, y: 2 } } })).toBe(
    hash,
  );
  const reversed = Object.fromEntries(Object.entries(plan).reverse()) as Plan;
  expect(await contentHash(reversed)).toBe(hash);
  const step = { id: "f.X.1", nodeId: "a", text: "Do that", retired: false };
  expect(await contentHash({ ...plan, steps: [step] })).not.toBe(hash);
});

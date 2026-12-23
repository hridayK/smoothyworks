import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { parsePlan } from "../packages/schema/src/index.ts";

// schema.EXAMPLE.1
const example = JSON.parse(
  readFileSync(
    new URL("../examples/notifications.json", import.meta.url),
    "utf8",
  ),
);

test("schema.EXAMPLE.1: the notification plan is valid", () => {
  expect(parsePlan(example)).toEqual({ ok: true, plan: example });
});

test("schema.EXAMPLE.1: it has the planned nodes, sections and decision", () => {
  const result = parsePlan(example);
  if (!result.ok) throw new Error("The example is not valid");
  const { nodes, steps, decisions } = result.plan;
  expect(nodes.map((node) => node.id)).toEqual([
    "api",
    "topic",
    "consumer",
    "channels",
  ]);
  expect(new Set(steps.map((step) => step.id.split(".")[1]))).toEqual(
    new Set([
      "ACCESS",
      "PUBLISH",
      "QUEUE",
      "CONSUME",
      "RULES",
      "DELIVER",
      "CHANNEL",
    ]),
  );
  expect(decisions).toHaveLength(1);
  expect(decisions[0]?.choice).toBe("Kafka");
  expect(decisions[0]?.rejected[0]?.option).toBe("Redis");
});

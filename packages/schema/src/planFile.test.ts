import { expect, test } from "vitest";
import example from "../../../examples/notifications.json";
import { parsePlanFile } from "./planFile.ts";

const file = {
  plan: example,
  comments: [
    {
      id: "t1",
      target: { kind: "step", id: "notifications.QUEUE.1" },
      resolved: false,
      comments: [
        {
          id: "c1",
          author: "you",
          createdAt: "2026-12-23T10:00:00.000Z",
          text: "Why by user?",
        },
      ],
    },
  ],
};

test("canvas.SAVE.1: a file with a plan and comments is read unchanged", () => {
  const written = JSON.parse(JSON.stringify(file));
  expect(parsePlanFile(written)).toEqual({ ok: true, file });
});

test("canvas.SAVE.1: a plan on its own is read with no comments", () => {
  expect(parsePlanFile(example)).toEqual({
    ok: true,
    file: { plan: example, comments: [] },
  });
});

test("canvas.SAVE.1: a broken plan gives the exact place", () => {
  const broken = structuredClone(file);
  broken.plan.links[0] = { id: "x", from: "gone", to: "api", label: "" };
  expect(parsePlanFile(broken)).toEqual({
    ok: false,
    errors: [
      {
        path: "plan.links.0.from",
        message: 'Link "x" points to a missing node, "gone".',
      },
    ],
  });
  for (const input of [null, "text", 3, [], {}]) {
    expect(parsePlanFile(input).ok).toBe(false);
  }
});

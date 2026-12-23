import type { Comment, Target } from "@planner/schema";
import { expect, test } from "vitest";
import { openCount, reply, setResolved, startThread } from "./threads.ts";

const target: Target = { kind: "step", id: "a.B.1" };
const comment = (id: string): Comment => ({
  id,
  author: "you",
  createdAt: "2026-12-23T10:00:00.000Z",
  text: id,
});

test("canvas.COMMENT.1: threads take replies, and resolving lowers the count", () => {
  let threads = startThread([], "t1", target, comment("one"));
  threads = startThread(threads, "t2", target, comment("two"));
  threads = reply(threads, "t1", comment("three"));
  expect(threads[0]?.comments.map(({ id }) => id)).toEqual(["one", "three"]);
  expect(openCount(threads, "step", "a.B.1")).toBe(2);
  expect(openCount(threads, "node", "a.B.1")).toBe(0);
  threads = setResolved(threads, "t1", true);
  expect(openCount(threads, "step", "a.B.1")).toBe(1);
  threads = setResolved(threads, "t1", false);
  expect(openCount(threads, "step", "a.B.1")).toBe(2);
});

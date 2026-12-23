import type { Plan } from "@planner/schema";
import { expect, test, vi } from "vitest";
import { DraftSaver } from "./draftSaver.ts";

const plan = (title: string) => ({ title }) as Plan;

function setUp(send: (version: number, plan: Plan) => Promise<unknown>) {
  return new DraftSaver({
    plan: plan("start"),
    version: 1,
    send: async (version, now) => {
      await send(version, now);
      return { version: version + 1 };
    },
    isConflict: (error) => error === "conflict",
    delay: 1,
    retryDelay: 1,
  });
}

test("server.API.1: saves run one at a time, each on the version before it", async () => {
  const sent: [number, string][] = [];
  const saver = setUp(async (version, { title }) => {
    sent.push([version, title]);
    if (title === "a") saver.change(plan("c"));
  });
  saver.change(plan("a"));
  expect(saver.status).toBe("saving");
  expect(await saver.flush()).toBe(true);
  expect(sent).toEqual([
    [1, "a"],
    [2, "c"],
  ]);
  expect(saver.version).toBe(3);
});

test("server.API.1: after a conflict nothing more is sent", async () => {
  const send = vi.fn().mockRejectedValue("conflict");
  const saver = setUp(send);
  saver.change(plan("a"));
  expect(await saver.flush()).toBe(false);
  saver.change(plan("b"));
  expect(await saver.flush()).toBe(false);
  expect(saver.status).toBe("conflict");
  expect(send).toHaveBeenCalledTimes(1);
});

test("server.API.1: a save is tried again when the server comes back", async () => {
  const send = vi.fn().mockRejectedValueOnce("off").mockResolvedValue(null);
  const saver = setUp(send);
  saver.change(plan("a"));
  expect(await saver.flush()).toBe(false);
  expect(saver.status).toBe("offline");
  await vi.waitFor(() => expect(saver.status).toBe("saved"));
});

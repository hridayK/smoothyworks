import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parsePlanFile } from "@planner/schema";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import example from "../../../examples/notifications.json" with {
  type: "json",
};
import type { Actor } from "./audit.ts";
import { replyToThread, startThread } from "./comments.ts";
import { type Database, openDatabase } from "./database.ts";
import {
  approveRevision,
  createPlan,
  getPlan,
  getRevision,
  importPlan,
  submitDraft,
} from "./plans.ts";
import { createProject, listProjects, localPerson } from "./projects.ts";
import { archivePlan, deletePlan, deleteProject } from "./removal.ts";
import { connectFolder } from "./repository.ts";
import { searchPlans } from "./search.ts";
import { openSigner, type Signer } from "./signing.ts";
import { comments, revisions } from "./tables.ts";
import { mayEdit, startPlan } from "./work.ts";

const parsed = parsePlanFile(example);
if (!parsed.ok) throw new Error("The example is not valid.");
const file = parsed.file;

let db: Database;
let close: () => Promise<void>;
let folder: string;
let me: Actor;
let signer: Signer;
let projectId: string;
let planId: string;
let revisionId: string;
let threadId: string;

beforeAll(async () => {
  ({ db, close } = await openDatabase("memory"));
  folder = await mkdtemp(join(tmpdir(), "planner-removal-"));
  me = { kind: "person", id: (await localPerson(db)).id };
  signer = await openSigner(db, me.id, folder);
});
afterAll(async () => {
  await close();
  await rm(folder, { recursive: true, force: true });
});
beforeEach(async () => {
  projectId = (await createProject(db, me, "P")).id;
  planId = (await importPlan(db, me, projectId, file, undefined)).id;
  revisionId = (await submitDraft(db, me, planId, 1)).id;
  const target = { kind: "node", id: "api" } as const;
  threadId = (await startThread(db, me, planId, target, "Hi")).id;
  await start();
});

const start = () =>
  startPlan(db, me, {
    projectId,
    branch: "b",
    feature: "notifications",
    title: "N",
  });
const listed = async () =>
  (await listProjects(db)).find(({ id }) => id === projectId)?.plans;
const allowed = async () =>
  (await mayEdit(db, { projectId, branch: "b" }, "c")).allowed;

test("plan.REMOVE.1: a deleted plan is gone, and its name can be used again", async () => {
  expect(await listed()).toMatchObject([{ approved: false, archived: false }]);
  await deletePlan(db, me, planId);
  expect(await listed()).toEqual([]);
  expect(await searchPlans(db, projectId, "")).toEqual([]);
  await expect(getPlan(db, planId)).rejects.toThrow();
  await expect(getRevision(db, revisionId)).rejects.toThrow();
  await expect(approveRevision(db, me, signer, revisionId)).rejects.toThrow();
  await expect(deletePlan(db, me, planId)).rejects.toThrow();
  expect(
    await db.select().from(comments).where(eq(comments.threadId, threadId)),
  ).toEqual([]);
  // server.STORE.2: revisions are add-only.
  expect(
    await db.select().from(revisions).where(eq(revisions.planId, planId)),
  ).toHaveLength(1);

  const again = await importPlan(db, me, projectId, file, undefined);
  expect(again.id).not.toBe(planId);
  expect((await getPlan(db, again.id)).revisions).toEqual([]);
  expect((await getPlan(db, again.id)).threads).toEqual([]);
});

test("plan.REMOVE.1: an approved plan is archived, allows no edits, and comes back", async () => {
  await approveRevision(db, me, signer, revisionId);
  expect(await allowed()).toBe(true);
  await expect(deletePlan(db, me, planId)).rejects.toThrow("Archive it");

  await archivePlan(db, me, planId, true);
  expect(await listed()).toMatchObject([{ approved: true, archived: true }]);
  expect(await allowed()).toBe(false);
  expect(await searchPlans(db, projectId, "")).toEqual([]);
  const feature = { feature: "notifications", title: "N" };
  for (const attempt of [
    () => getPlan(db, planId),
    () => start(),
    () => createPlan(db, me, projectId, feature),
    () => importPlan(db, me, projectId, file, undefined),
    () => replyToThread(db, me, threadId, "Hi"),
  ]) {
    await expect(attempt()).rejects.toThrow("is archived");
  }

  await archivePlan(db, me, planId, false);
  expect(await allowed()).toBe(true);
  const { revisions: kept, threads } = await getPlan(db, planId);
  expect(kept[0]?.approvals).toHaveLength(1);
  expect(threads).toHaveLength(1);
});

test("project.REMOVE.1: a deleted project is hidden, and comes back with its ID", async () => {
  await approveRevision(db, me, signer, revisionId);
  await connectFolder(db, me, projectId, folder);
  const agent: Actor = { kind: "agent", id: me.id };
  expect(() => deleteProject(db, agent, projectId)).toThrow("Only a person");

  await deleteProject(db, me, projectId);
  expect(await listed()).toBeUndefined();
  const found = await searchPlans(db, undefined, "");
  expect(found.map((plan) => plan.planId)).not.toContain(planId);
  const feature = { feature: "other", title: "O" };
  for (const attempt of [
    () => getPlan(db, planId),
    () => getRevision(db, revisionId),
    () => createPlan(db, me, projectId, feature),
    () => start(),
    () => replyToThread(db, me, threadId, "Hi"),
    () => deleteProject(db, me, projectId),
  ]) {
    await expect(attempt()).rejects.toThrow();
  }
  const answer = await mayEdit(db, { projectId, branch: "b" }, "c");
  expect(answer).toMatchObject({ allowed: false });
  expect(answer.reason).toContain("was deleted");

  // What "planner init" asks for when the project is not in the list.
  const back = await createProject(db, me, "Folder name", projectId);
  expect(back).toEqual({ id: projectId, name: "P" });
  expect(await allowed()).toBe(true);
  expect((await getPlan(db, planId)).revisions[0]?.approvals).toHaveLength(1);
  await expect(createProject(db, me, "P", projectId)).rejects.toThrow(
    "already exists",
  );
});

test("plan.REMOVE.1: a deleted plan allows no edits, and agents cannot remove plans", async () => {
  const agent: Actor = { kind: "agent", id: me.id };
  expect(() => deletePlan(db, agent, planId)).toThrow("Only a person");
  expect(() => archivePlan(db, agent, planId, true)).toThrow("Only a person");
  await deletePlan(db, me, planId);
  expect(await allowed()).toBe(false);
});

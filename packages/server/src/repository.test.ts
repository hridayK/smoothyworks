import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { type Plan, parsePlanFile } from "@planner/schema";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import example from "../../../examples/notifications.json" with {
  type: "json",
};
import type { Actor } from "./audit.ts";
import { type Database, openDatabase } from "./database.ts";
import { addTerm } from "./glossary.ts";
import { createPlan, getPlan, importPlan, submitDraft } from "./plans.ts";
import { createProject, localPerson } from "./projects.ts";
import {
  acceptStep,
  approveAndSave,
  connectFolder,
  describeRepository,
  exportPlan,
  tracePlan,
} from "./repository.ts";
import { openSigner, type Signer } from "./signing.ts";
import { checkRepository } from "./trace/check.ts";
import { readAccepted, readerOf, writeAccepted } from "./trace/files.ts";

const parsed = parsePlanFile(example);
if (!parsed.ok) throw new Error("The example is not valid.");
const file = parsed.file;
const STEP = "notifications.ACCESS.1";

let db: Database;
let close: () => Promise<void>;
let folder: string;
let me: Actor;
let signer: Signer;
let root: string;
let projectId: string;
let planId: string;

beforeAll(async () => {
  ({ db, close } = await openDatabase("memory"));
  folder = await mkdtemp(join(tmpdir(), "planner-saved-"));
  me = { kind: "person", id: (await localPerson(db)).id };
  signer = await openSigner(db, me.id, folder);
});
afterAll(async () => {
  await close();
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});
beforeEach(async () => {
  root = await mkdtemp(join(folder, "repository-"));
  await promisify(execFile)("git", ["init", "-q", root]);
  projectId = (await createProject(db, me, "P")).id;
  await put("planner.json", JSON.stringify({ project: projectId }));
  planId = (await importPlan(db, me, projectId, file, undefined)).id;
  await submitDraft(db, me, planId, 1);
});

const put = (path: string, text: string) => writeFile(join(root, path), text);
const read = (path: string) => readFile(join(root, path), "utf8");
const approve = async () =>
  approveAndSave(
    db,
    me,
    signer,
    (await getPlan(db, planId)).revisions[0]?.id ?? "",
  );
const connect = () => connectFolder(db, me, projectId, root);
const code = (value: string) =>
  `// ${STEP}\nexport const a = () => ${value};\n`;

test("trace.EXPORT.1, glossary.EXPORT.1: approving saves the plan, the key and the glossary", async () => {
  await connect();
  const term = { term: "Topic", meaning: "A stream.", otherNames: [] };
  await addTerm(db, me, projectId, term);
  const { files, problem } = await approve();
  expect(problem).toBeNull();
  expect(files).toEqual([
    ".plans/notifications.yaml",
    expect.stringMatching(/^\.plans\/keys\/[0-9a-f]{16}\.yaml$/),
    ".plans/glossary.yaml",
  ]);
  expect(await read(".plans/glossary.yaml")).toContain("meaning: A stream.");
  for (const path of files) {
    const text = await read(path);
    expect(text).not.toContain("PRIVATE");
    expect(text).not.toContain("approver: You"); // An ID, never a name.
  }
  const { findings } = await checkRepository(root);
  expect(findings.every(({ message }) => message.includes("missing"))).toBe(
    true,
  );
  expect(await tracePlan(db, planId)).toMatchObject({
    saved: true,
    revision: 1,
  });
});

test("trace.EXPORT.1: an approval counts even when it cannot be saved", async () => {
  expect(await approve()).toMatchObject({ files: [], problem: null });
  await expect(exportPlan(db, me, planId)).rejects.toThrow("planner init");
  await connect();
  await put("planner.json", JSON.stringify({ project: "another" }));
  await expect(exportPlan(db, me, planId)).rejects.toThrow("no longer has");
  expect((await tracePlan(db, planId)).problem).toContain("no longer has");
  await put("planner.json", JSON.stringify({ project: projectId }));
  expect((await tracePlan(db, planId)).saved).toBe(false);
  await exportPlan(db, me, planId);
  expect((await tracePlan(db, planId)).saved).toBe(true);
  expect(await describeRepository(db, planId)).toEqual({
    folder: root,
    visibility: "local",
  });
  const reserved = { feature: "glossary", title: "G" };
  await expect(createPlan(db, me, projectId, reserved)).rejects.toThrow(
    "cannot be the name of a feature",
  );
});

test("trace.ACCEPT.1: a person accepts the code they saw, and a change asks again", async () => {
  await connect();
  await approve();
  const step = async () => (await tracePlan(db, planId)).steps[STEP];
  const accept = (fingerprints: string[], actor = me) =>
    acceptStep(db, actor, signer, planId, { step: STEP, fingerprints });
  expect(await step()).toMatchObject({ state: "planned", canAccept: false });
  await expect(accept([])).rejects.toThrow("no code for this step");

  await put("a.ts", code("1"));
  const seen = (await step())?.fingerprints ?? [];
  expect(await step()).toMatchObject({
    state: "tagged",
    canAccept: true,
    places: [{ path: "a.ts", line: 1, code: "export const a = () => 1;" }],
  });
  await put("a.ts", code("2"));
  await expect(accept(seen)).rejects.toThrow("changed after you opened it");
  await put("a.ts", code("1"));
  expect(() => accept(seen, { kind: "agent", id: me.id })).toThrow(
    "Only a person",
  );
  const theirs = {
    id: "notifications.ACCESS.2",
    text: "Theirs",
    fingerprints: [],
    approver: "someone",
    acceptedAt: "2026-12-01T00:00:00.000Z",
    key: "0123456789abcdef",
    signature: "AAAA",
  };
  await writeAccepted(root, "notifications", [theirs]);
  await accept(seen);
  const saved = await readAccepted(readerOf(root), "notifications");
  expect(saved).toEqual([expect.objectContaining({ id: STEP }), theirs]);
  await writeAccepted(root, "notifications", saved.slice(0, 1));
  expect(await step()).toMatchObject({ state: "accepted", canAccept: false });
  expect((await checkRepository(root)).features[0]?.steps[0]?.state).toBe(
    "accepted",
  );
  await put("a.ts", code("2"));
  expect(await step()).toMatchObject({
    state: "needs-review",
    canAccept: true,
  });

  // A key that is only in the folder proves nothing here.
  const forged = (await read(".plans/notifications.accepted.yaml")).replace(
    /signature: .../,
    "signature: AAA",
  );
  await put(".plans/notifications.accepted.yaml", forged);
  expect((await step())?.state).toBe("tagged");
});

test("trace.STATE.1: the report named in planner.json is read", async () => {
  await connect();
  await approve();
  const testReports = ["junit.xml", "not-there.xml"];
  await put(
    "planner.json",
    JSON.stringify({ project: projectId, testReports }),
  );
  await put("a.ts", code("1"));
  await put(
    "junit.xml",
    `<testsuites><testcase name="${STEP}: works"/></testsuites>`,
  );
  const { steps } = await tracePlan(db, planId);
  expect(steps[STEP]).toMatchObject({
    state: "tested",
    tests: [{ name: `${STEP}: works`, outcome: "passed" }],
  });
  const active = (file.plan as Plan).steps.filter((one) => !one.retired);
  expect(Object.keys(steps)).toHaveLength(active.length);
});

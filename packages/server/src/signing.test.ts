import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import {
  type Approval,
  approvalMessage,
  contentHash,
  type Plan,
  verifyApproval,
} from "@planner/schema";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Database, openDatabase } from "./database.ts";
import { localPerson } from "./projects.ts";
import { KEY_FILE, openSigner, type Signer } from "./signing.ts";
import { signingKeys } from "./tables.ts";

let folder: string;
let db: Database;
let close: () => Promise<void>;
let me: string;
let signer: Signer;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "planner-key-"));
  ({ db, close } = await openDatabase("memory"));
  me = (await localPerson(db)).id;
  signer = await openSigner(db, me, folder);
});
afterAll(async () => {
  await close();
  await rm(folder, { recursive: true, force: true });
});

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
  layout: { a: { x: 0, y: 0 } },
};

test("approve.SIGN.1: the key is made once, and only the user can read it", async () => {
  const file = join(folder, KEY_FILE);
  const first = await readFile(file, "utf8");
  expect(first).toContain("BEGIN PRIVATE KEY");
  expect((await openSigner(db, me, folder)).keyId).toBe(signer.keyId);
  expect(await readFile(file, "utf8")).toBe(first);
  expect(await db.select().from(signingKeys)).toHaveLength(1);

  if (process.platform === "win32") {
    const rights = execFileSync("icacls", [file], { encoding: "utf8" })
      .split("\n")
      .filter((line) => /:\(/.test(line));
    expect(rights).toHaveLength(1);
    expect(rights[0]?.toLowerCase()).toContain(
      `\\${userInfo().username.toLowerCase()}:(f)`,
    );
  } else {
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  }
});

test("approve.SIGN.1: changing any step breaks the approval, and moving a node does not", async () => {
  const [key] = await db.select().from(signingKeys);
  const approval: Approval = {
    project: "p",
    feature: "f",
    contentHash: await contentHash(plan),
    approver: me,
    approvedAt: new Date().toISOString(),
  };
  const signature = signer.sign(approvalMessage(approval));
  const check = (now: Plan, claim = approval) =>
    verifyApproval(now, claim, signature, key?.publicKey ?? "");

  expect(await check(plan)).toBe(true);
  expect(await check({ ...plan, layout: { a: { x: 9, y: 9 } } })).toBe(true);

  const [step] = plan.steps;
  if (!step) throw new Error("The plan has no step.");
  for (const change of [{ text: "Do that" }, { retired: true }]) {
    const changed = { ...plan, steps: [{ ...step, ...change }] };
    expect(await check(changed)).toBe(false);
    // Claiming the new hash does not help without a new signature.
    const hash = await contentHash(changed);
    expect(await check(changed, { ...approval, contentHash: hash })).toBe(
      false,
    );
  }
  expect(await check(plan, { ...approval, approver: "other" })).toBe(false);
  expect(await verifyApproval(plan, approval, "bad", "bad")).toBe(false);
});

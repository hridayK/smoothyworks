import { execFile } from "node:child_process";
import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import {
  acceptanceMessage,
  approvalMessage,
  contentHash,
  type Plan,
} from "@planner/schema";
import { afterEach, beforeEach, expect, test } from "vitest";
import { asMarkdown, asText, checkRepository } from "./check.ts";
import {
  keyName,
  planPath,
  writeAccepted,
  writeGlossary,
  writePlan,
} from "./files.ts";
import { scanReferences } from "./scan.ts";
import { fingerprintsOf } from "./states.ts";

const run = promisify(execFile);
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "planner-check-"));
  await run("git", ["init", "-q", "-b", "main", root]);
});
afterEach(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));

async function put(path: string, text: string) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}
async function commit() {
  const git = (...args: string[]) => run("git", ["-C", root, ...args]);
  await git("add", "-A");
  await git("-c", "user.name=T", "-c", "user.email=t@t", "commit", "-qm", "x");
  return (await git("rev-parse", "HEAD")).stdout.trim();
}

const newKey = () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  return {
    privateKey,
    publicKey: publicKey
      .export({ type: "spki", format: "der" })
      .toString("base64"),
  };
};
type Key = ReturnType<typeof newKey>;
const key = newKey();
const signWith = (privateKey: KeyObject, message: string) =>
  sign(null, Buffer.from(message), privateKey).toString("base64");

const step = (number: number, retired = false) => ({
  id: `pay.API.${number}`,
  nodeId: retired ? null : "api",
  text: `Step | ${number}`,
  retired,
});
const plan: Plan = {
  schemaVersion: 1,
  project: "p1",
  feature: "pay",
  title: "Pay",
  summary: "Line one.\nLine two: # not a comment",
  nodes: [{ id: "api", type: "api", title: "API", description: "" }],
  links: [],
  steps: [step(1), step(2), step(3, true)],
  decisions: [],
  layout: { api: { x: 1.5, y: 2 } },
};

async function approve(changes: Partial<Plan> = {}, by: Key = key, at = "01") {
  const approved = { ...plan, ...changes };
  const hash = await contentHash(approved);
  const approvedAt = `2026-12-${at}T00:00:00.000Z`;
  const message = approvalMessage({
    project: approved.project,
    feature: approved.feature,
    contentHash: hash,
    approver: "me",
    approvedAt,
  });
  return writePlan(root, {
    revision: 1,
    plan: approved,
    contentHash: hash,
    approvals: [
      {
        approver: "me",
        approvedAt,
        signature: signWith(by.privateKey, message),
        publicKey: by.publicKey,
      },
    ],
  });
}

async function accept(id: string, by: Key = key) {
  const references = await scanReferences(root, ["pay"]);
  const text = plan.steps.find((one) => one.id === id)?.text ?? "";
  const fingerprints = fingerprintsOf(references.filter((r) => r.id === id));
  const acceptedAt = "2026-12-02T00:00:00.000Z";
  const what = { text, fingerprints, approver: "me", acceptedAt };
  const message = acceptanceMessage({
    ...what,
    project: "p1",
    feature: "pay",
    step: id,
  });
  await writeAccepted(root, "pay", [
    {
      id,
      ...what,
      key: keyName(by.publicKey),
      signature: signWith(by.privateKey, message),
    },
  ]);
}

const CODE = `// pay.API.1
export const one = () => 1;

// pay.API.2
export const two = () => 2;
`;
const report = (second = "") =>
  put(
    "reports/junit.xml",
    `<testsuites><testcase name="pay.API.1: a"/><testcase name="pay.API.2: b">${second}</testcase></testsuites>`,
  );
const check = async (options?: Parameters<typeof checkRepository>[1]) => {
  const result = await checkRepository(root, options);
  const list = (level: string) =>
    result.findings.filter((f) => f.level === level).map((f) => f.message);
  return {
    result,
    errors: list("error"),
    warnings: list("warning"),
    states: result.features[0]?.steps.map(({ state }) => state),
  };
};
const reports = ["reports/junit.xml"];

test("trace.EXPORT.1: a saved plan can be verified with the server off", async () => {
  expect(await approve()).toEqual([
    ".plans/pay.yaml",
    `.plans/keys/${keyName(key.publicKey)}.yaml`,
  ]);
  await put("src/a.ts", CODE);
  await report();
  const { errors, warnings, states, result } = await check({ reports });
  expect([errors, warnings]).toEqual([[], []]);
  expect(states).toEqual(["tested", "tested"]);
  expect(result.features[0]?.title).toBe("Pay");

  // Git may change the ends of lines on Windows, which breaks nothing.
  const file = join(root, planPath("pay"));
  const text = await readFile(file, "utf8");
  await writeFile(file, text.replaceAll("\n", "\r\n"));
  expect((await check({ reports })).errors).toEqual([]);
});

test("glossary.EXPORT.1: the terms can be read with the server off", async () => {
  const term = { term: "Topic", meaning: "A stream.", otherNames: ["Topics"] };
  await writeGlossary(root, [{ ...term, id: "x", version: 1 }]);
  const text = await readFile(join(root, ".plans", "glossary.yaml"), "utf8");
  expect(text).toContain("term: Topic\n    meaning: A stream.");
  expect((await check()).result.features).toEqual([]);
});

test("trace.CHECK.1: an invalid signature fails", async () => {
  await approve();
  await put("src/a.ts", CODE);
  const file = join(root, planPath("pay"));
  const text = await readFile(file, "utf8");
  await writeFile(file, text.replace("title: Pay", "title: Changed"));
  expect((await check()).errors).toEqual([
    "The plan was changed after it was approved.",
  ]);
  await writeFile(file, text.replace(/signature: ..../, "signature: AAAA"));
  expect((await check()).errors).toEqual(["The signature is not valid."]);
  await writeFile(file, "a: [");
  expect((await check()).errors).toEqual([
    ".plans/pay.yaml is not valid YAML.",
  ]);
  await rm(join(root, ".plans", "keys"), { recursive: true });
  await writeFile(file, text);
  expect((await check()).errors[0]).toContain("is not trusted yet");
});

test("trace.CHECK.1: a missing, unknown or removed step fails", async () => {
  await approve();
  await put(
    "src/a.ts",
    "// pay.API.1\nexport const one = () => 1;\n// pay.API.3 pay.API.9 other.API.1\nexport const x = 1;\n",
  );
  const { errors, states, result } = await check();
  expect(errors).toEqual([
    "pay.API.2 is missing in the code: Step | 2",
    "pay.API.3 was removed from the plan.",
    "pay.API.9 is not in the plan.",
  ]);
  expect(states).toEqual(["tagged", "planned"]);
  expect(asText(result).join("\n")).toContain(
    "ERROR   pay: pay.API.9 is not in the plan. (src/a.ts:3)",
  );
  // A test that names a step does not build it.
  await put("src/a.test.ts", 'test("pay.API.2: x", () => { a(); });\n');
  expect((await check()).states).toEqual(["tagged", "planned"]);
});

test("trace.STATE.1: an empty function stays tagged, and a failing test does not count", async () => {
  await approve();
  await put("src/a.ts", CODE.replace("() => 1", "() => {}"));
  await report();
  const { warnings, states } = await check({ reports });
  expect(states).toEqual(["tagged", "tested"]);
  expect(warnings).toEqual([
    "pay.API.1 is only a name so far, with no code in it.",
  ]);

  await put("src/a.ts", CODE);
  await report("<failure/>");
  const failed = await check({ reports });
  expect(failed.states).toEqual(["tested", "tagged"]);
  expect(failed.warnings).toEqual(["pay.API.2 has a test that fails."]);
  expect(failed.errors).toEqual([]);
});

test("trace.ACCEPT.1: changing accepted code asks for a new review", async () => {
  await approve();
  await put("src/a.ts", CODE);
  await accept("pay.API.1");
  expect((await check()).states).toEqual(["accepted", "tagged"]);
  await put("src/b.ts", `\n\n${CODE.replace("() => 1", "() =>\n  1")}`);
  await rm(join(root, "src", "a.ts"));
  expect((await check()).states).toEqual(["accepted", "tagged"]);

  await put("src/b.ts", CODE.replace("() => 1", "() => 5"));
  const { states, warnings } = await check();
  expect(states).toEqual(["needs-review", "tagged"]);
  expect(warnings[0]).toBe("pay.API.1 changed after it was accepted.");

  // New words in the plan need a new look as well.
  await put("src/b.ts", CODE);
  const words = { ...step(1), text: "Something else" };
  await approve({ steps: [words, step(2), step(3, true)] });
  expect((await check()).states).toEqual(["needs-review", "tagged"]);

  await approve();
  await accept("pay.API.1", { ...newKey(), publicKey: key.publicKey });
  const forged = await check();
  expect(forged.errors[0]).toContain("no valid signature for pay.API.1");
  expect(forged.states).toEqual(["tagged", "tagged"]);
});

test("trace.CHECK.2: a pull request cannot bring its own key", async () => {
  await put("planner.json", JSON.stringify({ project: "p1" }));
  await approve({}, key, "05");
  await put("src/a.ts", CODE);
  const main = await commit();
  expect((await check({ trust: main })).errors).toEqual([]);

  // It replaces both the key and the plan.
  const mine = newKey();
  await rm(join(root, ".plans"), { recursive: true });
  await approve({ title: "Mine" }, mine, "06");
  expect((await check()).errors).toEqual([]);
  expect((await check({ trust: main })).errors).toEqual([
    expect.stringContaining(`${keyName(mine.publicKey)} is not trusted yet`),
  ]);
  // It gives its own key the name of a trusted one.
  await rm(join(root, ".plans", "keys"), { recursive: true });
  const file = join(root, planPath("pay"));
  const text = await readFile(file, "utf8");
  await writeFile(
    file,
    text.replaceAll(keyName(mine.publicKey), keyName(key.publicKey)),
  );
  expect((await check({ trust: main })).errors).toEqual([
    "The signature is not valid.",
  ]);

  // It uses an older plan, or a plan from another project, with a good key.
  await approve({ title: "Older" }, key, "02");
  expect((await check({ trust: main })).errors).toEqual([
    "This is an older plan than the one on the main branch, revision 1.",
  ]);
  await put("planner.json", JSON.stringify({ project: "p2" }));
  await approve({ project: "p2" }, key, "07");
  expect((await check({ trust: main })).errors).toEqual([
    "The plan belongs to another project.",
  ]);
  await rm(join(root, ".plans"), { recursive: true });
  expect((await check({ trust: main })).warnings).toEqual([
    "The plan is on the main branch, but was removed here.",
  ]);
  await expect(check({ trust: "nowhere" })).rejects.toThrow("was not found");
});

test("trace.CHECK.2: the summary links to the code, and words stay words", async () => {
  await approve();
  await put("src/a b.ts", CODE);
  const { result } = await check();
  const page = asMarkdown(result, "https://host/r/blob/abc");
  expect(page).toContain("(https://host/r/blob/abc/src/a%20b.ts#L1)");
  expect(page).toContain("| pay.API.1 | Tagged | Step &#124; 1 |");
  expect(
    asMarkdown({ features: [], findings: [], hasReport: false }, null),
  ).toBe("## Plan check\n\nThere are no plans yet.\n");
});

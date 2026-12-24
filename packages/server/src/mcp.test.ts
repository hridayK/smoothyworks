import { mkdtemp, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAdaptorServer } from "@hono/node-server";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { asProposal, type Proposal, parsePlanFile } from "@planner/schema";
import { desc } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import example from "../../../examples/notifications.json" with {
  type: "json",
};
import { createAgentToken, revokeAgentToken } from "./agentTokens.ts";
import { createApp } from "./app.ts";
import type { Actor } from "./audit.ts";
import { resolveThread, startThread } from "./comments.ts";
import { type Database, openDatabase } from "./database.ts";
import { acceptSuggestion, listSuggestions } from "./glossary.ts";
import {
  approveRevision,
  discardDraft,
  getPlan,
  saveDraft,
  submitDraft,
} from "./plans.ts";
import { createProject, localPerson } from "./projects.ts";
import { openSigner, type Signer } from "./signing.ts";
import { auditEvents, work as workTable } from "./tables.ts";
import { mayEdit } from "./work.ts";

const parsed = parsePlanFile(example);
if (!parsed.ok) throw new Error("The example is not valid.");
const proposal = asProposal(parsed.file.plan);

let db: Database;
let folder: string;
let me: Actor;
let signer: Signer;
let url: string;
let agent: { id: string; token: string };
let client: Client;
const closing: (() => unknown)[] = [];

async function connect(token: string) {
  const made = new Client({ name: "test", version: "1.0.0" });
  await made.connect(
    new StreamableHTTPClientTransport(new URL(`${url}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  closing.unshift(() => made.close());
  return made;
}

beforeAll(async () => {
  const opened = await openDatabase("memory");
  db = opened.db;
  closing.push(opened.close);
  folder = await mkdtemp(join(tmpdir(), "planner-mcp-"));
  closing.push(() => rm(folder, { recursive: true, force: true }));
  me = { kind: "person", id: (await localPerson(db)).id };
  signer = await openSigner(db, me.id, folder);
  const hosts: string[] = [];
  const app = createApp({
    db,
    personId: me.id,
    hosts: () => hosts,
    secret: "s",
    signer,
  });
  const server = createAdaptorServer({ fetch: app.fetch });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve);
  });
  closing.unshift(() => server.close());
  const { port } = server.address() as AddressInfo;
  hosts.push(`127.0.0.1:${port}`);
  url = `http://127.0.0.1:${port}`;
  agent = await createAgentToken(db, me, "Claude Code");
  client = await connect(agent.token);
});
afterAll(async () => {
  for (const close of closing) await close();
});

/** Calls a tool and returns its answer, or its words when it refused. */
async function call(name: string, input: object, by = client) {
  const { content, isError } = await by.callTool({
    name,
    arguments: { ...input },
  });
  const [first] = content;
  const text = first?.type === "text" ? first.text : "";
  return isError ? { refused: text } : JSON.parse(text);
}

const newProject = async () => (await createProject(db, me, "P")).id;

async function begin(branch = "main") {
  const projectId = await newProject();
  const started = await call("start_plan", {
    projectId,
    branch,
    feature: "notifications",
    title: "Notifications",
  });
  const planId: string = started.planId;
  const propose = (basedOn: number, changes: Partial<Proposal> = {}) =>
    call("propose_revision", { planId, basedOn, ...proposal, ...changes });
  const approve = async () => {
    const id = (await getPlan(db, planId)).revisions[0]?.id ?? "";
    return approveRevision(db, me, signer, id);
  };
  const allowed = async (commit = "c1") =>
    (await mayEdit(db, { projectId, branch }, commit)).allowed;
  return { projectId, planId, started, propose, approve, allowed };
}

test("mcp.TOOLS.1: only a working agent token gets in, and no tool approves", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((tool) => tool.name).sort()).toEqual([
    "declare_patch",
    "get_glossary",
    "get_plan",
    "list_comments",
    "propose_revision",
    "reply_comment",
    "search_plans",
    "start_plan",
    "suggest_term",
  ]);
  await expect(connect("wrong")).rejects.toThrow();
  const other = await createAgentToken(db, me, "Other");
  const second = await connect(other.token);
  await revokeAgentToken(db, me, other.id);
  await expect(second.listTools()).rejects.toThrow();
});

test("mcp.TOOLS.1: start_plan makes a draft with a link, and keeps an existing plan", async () => {
  const { projectId, planId, started } = await begin();
  expect(started).toMatchObject({
    link: `${url}/plans/${planId}`,
    revision: 0,
    approved: false,
  });
  const again = await call("start_plan", {
    projectId,
    branch: "other",
    feature: "notifications",
    title: "Something else",
  });
  expect(again.planId).toBe(planId);
  expect(again.next).toContain("already had a plan");
  const unknown = await call("start_plan", {
    projectId: crypto.randomUUID(),
    branch: "main",
    feature: "x",
    title: "X",
  });
  expect(unknown.refused).toContain("project was not found");
});

test("mcp.TOOLS.1: propose_revision submits a plan in the agent's name", async () => {
  const { planId, propose } = await begin();
  expect(await propose(0)).toMatchObject({ revision: 1, approved: false });
  const view = await getPlan(db, planId);
  expect(view.changed).toBe(false);
  expect(asProposal(view.draft.plan)).toEqual(proposal);
  const [event] = await db
    .select()
    .from(auditEvents)
    .orderBy(desc(auditEvents.position))
    .limit(1);
  expect(event).toMatchObject({
    action: "revision.propose",
    actorKind: "agent",
    actorId: agent.id,
  });

  expect((await propose(0)).refused).toContain("newest revision is 1, not 0");
  expect((await propose(1)).refused).toContain("Nothing has changed");
});

test("mcp.TOOLS.1: a proposal waits for edits a person did not submit", async () => {
  const { planId, propose } = await begin();
  await propose(0);
  const { draft } = await getPlan(db, planId);
  await saveDraft(db, me, planId, draft.version, {
    ...draft.plan,
    title: "Edited by a person",
  });
  const refused = await propose(1, { title: "By the agent" });
  expect(refused.refused).toContain("not submitted");
  expect((await getPlan(db, planId)).draft.plan.title).toBe(
    "Edited by a person",
  );
  expect(await call("get_plan", { planId })).toMatchObject({
    unsubmittedEdits: true,
    plan: { title: proposal.title },
  });
  await discardDraft(db, me, planId, draft.version + 1);
  expect(await propose(1, { title: "By the agent" })).toMatchObject({
    revision: 2,
  });
});

test("mcp.TOOLS.1: a first proposal does not replace what a person began", async () => {
  const { planId, propose } = await begin();
  const { draft } = await getPlan(db, planId);
  await saveDraft(db, me, planId, draft.version, {
    ...draft.plan,
    summary: "My own words",
  });
  expect((await propose(0)).refused).toContain("not submitted");
});

test("mcp.TOOLS.1: steps left out are retired, and positions are kept", async () => {
  const { planId, propose } = await begin();
  await propose(0);
  const { draft } = await getPlan(db, planId);
  const node = proposal.nodes[0]?.id ?? "";
  await saveDraft(db, me, planId, draft.version, {
    ...draft.plan,
    layout: { [node]: { x: 7, y: 7 } },
  });
  const [first, ...rest] = proposal.steps;
  const answer = await propose(1, { steps: rest });
  expect(answer).toMatchObject({ revision: 2, retired: [first?.id] });
  const { plan } = (await getPlan(db, planId)).draft;
  expect(plan.layout).toEqual({ [node]: { x: 7, y: 7 } });
  expect(plan.steps.find((step) => step.id === first?.id)?.retired).toBe(true);

  const reused = await propose(2);
  expect(reused.refused).toMatch(
    /steps\.0\.id: The ID ".+" belongs to a removed step .+ Use ".+\.\d+"/,
  );
});

test("mcp.TOOLS.1: get_plan tells whether the plan is approved", async () => {
  const { planId, propose, approve } = await begin();
  await propose(0);
  const step = proposal.steps[0]?.id ?? "";
  const before = await call("get_plan", { planId });
  expect(before).toMatchObject({ revision: 1, approved: false });
  expect(before.stepStates[step]).toBe("not approved");
  expect(before.plan).toEqual(proposal);
  await approve();
  const after = await call("get_plan", { planId });
  expect(after.approved).toBe(true);
  expect(after.stepStates[step]).toBe("planned");
});

test("mcp.TOOLS.1: search_plans finds decisions from earlier plans", async () => {
  const { projectId, planId, propose } = await begin();
  await propose(0);
  const search = async (query: string) =>
    (await call("search_plans", { projectId, query })).plans;
  const decision = proposal.decisions[0];
  const [found] = await search(decision?.choice ?? "");
  expect(found).toMatchObject({ planId, revision: 1 });
  expect(found.decisions).toContainEqual(decision);
  expect(await search("")).toHaveLength(1);
  expect(await search("zebra")).toEqual([]);
});

test("mcp.TOOLS.1: comments can be read and answered", async () => {
  const { planId, propose } = await begin();
  await propose(0);
  const node = proposal.nodes[0];
  const target = { kind: "node" as const, id: node?.id ?? "" };
  await startThread(db, me, planId, target, "Why this one?");
  const list = async () =>
    (await call("list_comments", { planId })).threads as {
      threadId: string;
      about: object;
      comments: { author: string; text: string }[];
    }[];
  const [thread] = await list();
  expect(thread?.about).toEqual({ ...target, text: node?.title });
  const threadId = thread?.threadId;
  await call("reply_comment", { threadId, text: "It keeps the order." });
  expect((await list())[0]?.comments).toMatchObject([
    { author: "You", text: "Why this one?" },
    { author: "Claude Code", text: "It keeps the order." },
  ]);
});

test("glossary.AGENT.1: a suggested term counts once a person accepts it", async () => {
  const projectId = await newProject();
  const topic = { term: "Topic", meaning: "A stream.", otherNames: ["Topics"] };
  const suggest = (entry: object) =>
    call("suggest_term", { projectId, ...entry });
  const terms = async () => (await call("get_glossary", { projectId })).terms;
  expect(await suggest(topic)).toMatchObject({ suggested: true });
  expect(await terms()).toEqual([]);
  expect((await suggest({ ...topic, term: "topics" })).refused).toContain(
    "otherNames.0",
  );
  expect((await suggest({ term: "TOPICS", meaning: "x" })).refused).toContain(
    "already suggested",
  );
  const [waiting] = await listSuggestions(db, projectId);
  expect(waiting).toMatchObject({ ...topic, suggestedBy: "Claude Code" });
  await acceptSuggestion(db, me, waiting?.id ?? "");
  expect(await terms()).toEqual([topic]);
  expect(await listSuggestions(db, projectId)).toEqual([]);
  expect((await suggest(topic)).refused).toContain("It means: A stream.");
});

test("mcp.TOOLS.1: declare_patch allows edits until the next commit", async () => {
  const { projectId, propose, approve, allowed } = await begin();
  const commit = "a".repeat(40);
  expect(await allowed(commit)).toBe(false);
  const patch = { projectId, branch: "main", commit, reason: "A typo." };
  expect(await call("declare_patch", patch)).toMatchObject({ allowed: true });
  expect(await allowed(commit)).toBe(true);
  // After a commit, the plan that counted before counts again.
  expect(await allowed("b".repeat(40))).toBe(false);
  await propose(0);
  await approve();
  expect(await allowed("b".repeat(40))).toBe(true);

  const short = await call("declare_patch", { ...patch, commit: "abc" });
  expect(short.refused).toContain('commit: Use the full output of "git');
});

test("agent.HOOK.1: a newer revision blocks edits until it is approved", async () => {
  const { projectId, planId, propose, approve, allowed } = await begin();
  await propose(0);
  expect(await allowed()).toBe(false);
  await approve();
  expect(await allowed()).toBe(true);
  // Edits that were not submitted block nothing.
  const { draft } = await getPlan(db, planId);
  await saveDraft(db, me, planId, draft.version, { ...draft.plan, title: "N" });
  expect(await allowed()).toBe(true);
  await submitDraft(db, me, planId, draft.version + 1);
  expect(await allowed()).toBe(false);
  await approve();
  expect(await allowed()).toBe(true);
  const elsewhere = { projectId, branch: "other" };
  expect((await mayEdit(db, elsewhere, "c1")).allowed).toBe(false);
});

test("mcp.TOOLS.2: an invalid plan returns the exact field and the fix", async () => {
  const { planId, propose } = await begin();
  const [node, ...nodes] = proposal.nodes;
  const [step, ...steps] = proposal.steps;
  const refusals: [Partial<Record<keyof Proposal, unknown>>, string][] = [
    [
      { nodes: [{ ...node, type: "server" }, ...nodes] },
      'nodes.0.type: Invalid option: expected one of "api"|"queue"',
    ],
    [
      { steps: [{ ...step, id: "Bad" }, ...steps] },
      'steps.0.id: A step ID must look like "notifications.ACCESS.1".',
    ],
    [
      { steps: [{ ...step, id: "billing.API.1" }, ...steps] },
      `steps.0.id: Step "billing.API.1" must start with the plan's feature, "notifications".`,
    ],
    [
      { steps: [{ ...step, nodeId: "nowhere" }, ...steps] },
      'steps.0.nodeId: Step "',
    ],
    [{ title: " " }, "title: This cannot be empty."],
    [{ nodes: [], links: [], steps: [] }, "nodes: The plan has no nodes."],
  ];
  for (const [changes, message] of refusals) {
    const { refused } = await propose(0, changes as Partial<Proposal>);
    expect(refused).toContain(message);
  }
  expect((await getPlan(db, planId)).revisions).toEqual([]);
});

test("mcp.TOOLS.2: a plan above 30 nodes must be split", async () => {
  const { propose } = await begin();
  const many = (count: number) => ({
    nodes: Array.from({ length: count }, (_, index) => ({
      id: `n${index}`,
      type: "other" as const,
      title: `Node ${index}`,
      description: "",
    })),
    links: [],
    steps: [],
  });
  const { refused } = await propose(0, many(31));
  expect(refused).toContain("nodes: The plan has 31 nodes.");
  expect(refused).toContain("Split it into smaller features");
  expect(await propose(0, many(30))).toMatchObject({ revision: 1 });
});

test("approve.REQUEST.1: a request blocks approval until a new revision, and the agent sees it", async () => {
  const { projectId, planId, propose, approve } = await begin();
  await propose(0);
  const newest = async () => (await getPlan(db, planId)).revisions[0]?.id ?? "";
  const ask = (id: string) =>
    startThread(db, me, planId, { kind: "revision", id }, "Use three tabs.");
  const first = await newest();
  const { id: threadId } = await ask(first);
  await expect(ask(first)).rejects.toThrow("already requested");
  await expect(approve()).rejects.toThrow("asked for changes");
  expect(await call("get_plan", { planId })).toMatchObject({
    changesRequested: "Use three tabs.",
    approved: false,
  });
  const { threads } = await call("list_comments", { planId });
  expect(threads[0].about).toMatchObject({ text: "Revision 1" });
  const [work] = await db
    .select()
    .from(workTable)
    .orderBy(desc(workTable.position));
  const place = { projectId, branch: work?.branch ?? "" };
  expect((await mayEdit(db, place, "c")).reason).toContain("asked for changes");

  // Withdrawn and asked again, then answered with a new revision.
  await resolveThread(db, me, threadId, true);
  expect((await call("get_plan", { planId })).changesRequested).toBeNull();
  await resolveThread(db, me, threadId, false);
  await propose(1, { title: "Three tabs" });
  await call("reply_comment", { threadId, text: "Now three." });
  expect((await call("get_plan", { planId })).changesRequested).toBeNull();
  await expect(ask(first)).rejects.toThrow("newer revision");
  await approve();
  await expect(ask(await newest())).rejects.toThrow("already approved");
});

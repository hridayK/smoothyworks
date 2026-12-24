import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  type AuditEvent,
  type PlanView,
  type ProjectSummary,
  parsePlanFile,
} from "@planner/schema";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import example from "../../../examples/notifications.json" with {
  type: "json",
};
import { createApp } from "./app.ts";
import type { Actor } from "./audit.ts";
import { type Database, openDatabase } from "./database.ts";
import { suggestTerm } from "./glossary.ts";
import { approveRevision } from "./plans.ts";
import { localPerson } from "./projects.ts";
import { connectFolder, tracePlan } from "./repository.ts";
import { hashSecret } from "./secrets.ts";
import { createSession } from "./signIn.ts";
import { openSigner, type Signer } from "./signing.ts";
import { agentTokens, auditEvents, sessions } from "./tables.ts";

const parsed = parsePlanFile(example);
if (!parsed.ok) throw new Error("The example is not valid.");
const file = parsed.file;

let db: Database;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;
let me: Actor;
let cookie: string;
let folder: string;
let signer: Signer;
const HOST = "127.0.0.1:4317";
const SECRET = "local secret";

beforeAll(async () => {
  ({ db, close } = await openDatabase("memory"));
  folder = await mkdtemp(join(tmpdir(), "planner-app-"));
  me = { kind: "person", id: (await localPerson(db)).id };
  signer = await openSigner(db, me.id, folder);
  app = createApp({
    db,
    personId: me.id,
    hosts: () => [HOST],
    secret: SECRET,
    signer,
  });
  cookie = `planner_session=${await createSession(db, me.id)}`;
});
afterAll(async () => {
  await close();
  await rm(folder, { recursive: true, force: true });
});

type Headers = Record<string, string>;

/** Sends a request as the signed-in person, unless other headers are given. */
async function send(
  method: string,
  path: string,
  body?: unknown,
  headers: Headers = { cookie },
) {
  const response = await app.request(path, {
    method,
    headers: {
      host: HOST,
      ...headers,
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  return {
    status: response.status,
    body: JSON.parse(await response.text()),
    cookie: response.headers.get("set-cookie"),
  };
}

const local: Headers = { "x-planner-secret": SECRET };

/** A new project with the example plan in it. */
async function setUp() {
  const project = (await send("POST", "/api/projects", { name: "P" })).body.id;
  const added = await send("POST", `/api/projects/${project}/import`, { file });
  const plan: string = added.body.id;
  const view = async (): Promise<PlanView> =>
    (await send("GET", `/api/plans/${plan}`)).body;
  return { project, plan, view };
}

test("server.API.1: an outdated save is refused and changes nothing", async () => {
  const { plan, view } = await setUp();
  const { draft } = await view();
  const save = (title: string) =>
    send("PUT", `/api/plans/${plan}/draft`, {
      version: draft.version,
      plan: { ...draft.plan, title },
    });
  expect(await save("First tab")).toMatchObject({
    status: 200,
    body: { version: draft.version + 1 },
  });
  const second = await save("Second tab");
  expect(second.status).toBe(409);
  expect(second.body.code).toBe("conflict");
  expect((await view()).draft.plan.title).toBe("First tab");

  const old = { version: draft.version };
  for (const path of ["revisions", "discard"]) {
    expect((await send("POST", `/api/plans/${plan}/${path}`, old)).status).toBe(
      409,
    );
  }
});

test("server.API.1: a draft becomes a revision, and can go back to it", async () => {
  const { plan, view } = await setUp();
  const start = await view();
  expect(start.changed).toBe(true);
  const version = { version: start.draft.version };
  const discard = () => send("POST", `/api/plans/${plan}/discard`, version);
  expect((await discard()).status).toBe(409);

  const submit = () => send("POST", `/api/plans/${plan}/revisions`, version);
  const first = await submit();
  expect(first).toMatchObject({ status: 201, body: { number: 1 } });
  expect(await view()).toMatchObject({
    changed: false,
    revisions: [{ number: 1, approvals: [] }],
  });
  expect((await submit()).body.message).toContain("Nothing has changed");

  const moved = { ...start.draft.plan, layout: { api: { x: 5, y: 5 } } };
  await send("PUT", `/api/plans/${plan}/draft`, { ...version, plan: moved });
  expect((await view()).changed).toBe(false);

  const next = { version: version.version + 1 };
  const renamed = { ...start.draft.plan, title: "New" };
  await send("PUT", `/api/plans/${plan}/draft`, { ...next, plan: renamed });
  expect((await view()).changed).toBe(true);
  await send("POST", `/api/plans/${plan}/discard`, {
    version: next.version + 1,
  });
  expect((await view()).draft.plan).toEqual(start.draft.plan);
  const saved = await send("GET", `/api/revisions/${first.body.id}`);
  expect(saved.body.plan).toEqual(start.draft.plan);
});

test("server.API.1: only the newest revision can be approved, and once", async () => {
  const { plan, view } = await setUp();
  const { draft } = await view();
  const submit = async (version: number) =>
    (await send("POST", `/api/plans/${plan}/revisions`, { version })).body.id;
  const approve = (id: string) =>
    send("POST", `/api/revisions/${id}/approvals`);

  const first = await submit(draft.version);
  expect((await approve(first)).status).toBe(201);
  expect((await approve(first)).status).toBe(409);
  expect((await view()).revisions[0]?.approvals[0]?.approver).toBe("You");

  await send("PUT", `/api/plans/${plan}/draft`, {
    version: draft.version,
    plan: { ...draft.plan, title: "New" },
  });
  const second = await submit(draft.version + 1);
  expect((await approve(first)).body.message).toContain("no longer the newest");
  expect((await view()).revisions[0]?.approvals).toEqual([]);
  expect((await approve(second)).status).toBe(201);
});

test("server.API.1: importing over a plan needs its current version", async () => {
  const { project, plan, view } = await setUp();
  await send("POST", `/api/plans/${plan}/threads`, {
    target: { kind: "node", id: "api" },
    text: "Why?",
  });
  const { draft, threads } = await view();
  const path = `/api/projects/${project}/import`;
  const refused = await send("POST", path, { file });
  expect(refused.status).toBe(409);
  expect(refused.body).toMatchObject({
    code: "exists",
    existing: { planId: plan, version: draft.version },
  });
  expect((await view()).threads).toHaveLength(1);

  const copy = { plan: draft.plan, comments: threads };
  const done = await send("POST", path, {
    file: copy,
    replaceVersion: draft.version,
  });
  expect(done).toMatchObject({ status: 201, body: { id: plan } });
  expect((await view()).threads).toEqual(threads);

  // The same comments in another project get their own IDs.
  const other = await send("POST", "/api/projects", { name: "Other" });
  const added = await send("POST", `/api/projects/${other.body.id}/import`, {
    file: copy,
  });
  const second: PlanView = (await send("GET", `/api/plans/${added.body.id}`))
    .body;
  expect(second.draft.plan.project).toBe(other.body.id);
  expect(second.threads[0]?.comments[0]?.text).toBe("Why?");
  expect(second.threads[0]?.id).not.toBe(threads[0]?.id);
});

test("server.API.1: bad requests say what is wrong", async () => {
  const { plan, view } = await setUp();
  const { draft } = await view();
  const put = (changes: object) =>
    send("PUT", `/api/plans/${plan}/draft`, {
      version: draft.version,
      plan: { ...draft.plan, ...changes },
    });
  const broken = await put({ nodes: [] });
  expect(broken.status).toBe(400);
  expect(broken.body.errors[0].path).toBe("plan.links.0.from");
  expect((await put({ project: "other" })).body.message).toContain(
    "cannot be changed",
  );
  expect((await send("GET", "/api/plans/nonsense")).status).toBe(404);
  expect((await send("GET", `/api/plans/${me.id}`)).status).toBe(404);
  expect((await send("GET", "/api/nothing")).status).toBe(404);
  expect((await send("POST", "/api/projects")).status).toBe(400);
});

test("server.API.1: the project list shows each plan and its revision", async () => {
  const { project, plan, view } = await setUp();
  const { version } = (await view()).draft;
  await send("POST", `/api/plans/${plan}/revisions`, { version });
  const all: ProjectSummary[] = (await send("GET", "/api/projects")).body;
  expect(all.find(({ id }) => id === project)?.plans).toEqual([
    {
      id: plan,
      feature: "notifications",
      title: file.plan.title,
      revision: 1,
      approved: false,
      archived: false,
    },
  ]);
});

const queue = {
  term: "Dead-letter queue",
  meaning: "Holds messages that could not be delivered.",
  otherNames: ["DLQ"],
};

test("glossary.TERM.1: two entries cannot share a name, ignoring case", async () => {
  const { project } = await setUp();
  const path = `/api/projects/${project}/glossary`;
  const add = (entry: object) => send("POST", path, { ...queue, ...entry });
  expect((await add({})).status).toBe(201);
  for (const entry of [
    { otherNames: [] },
    { term: "dlq", otherNames: [] },
    { term: "Failed topic", otherNames: ["dead-letter  QUEUE"] },
  ]) {
    const refused = await add(entry);
    expect(refused.status).toBe(409);
    expect(refused.body.message).toContain("already in the glossary");
  }
  expect((await add({ term: "Dlq" })).status).toBe(400);
  expect((await send("GET", path)).body).toHaveLength(1);

  const other = await setUp();
  const there = `/api/projects/${other.project}/glossary`;
  expect((await send("POST", there, queue)).status).toBe(201);
});

test("glossary.TERM.1: the history shows what a term meant before", async () => {
  const { project } = await setUp();
  const path = `/api/projects/${project}/glossary`;
  const { id } = (await send("POST", path, queue)).body;
  const edit = (version: number, meaning: string) =>
    send("PUT", `/api/glossary/${id}`, {
      version,
      entry: { ...queue, meaning },
    });
  expect((await edit(1, "New meaning.")).body).toEqual({ version: 2 });
  expect((await edit(1, "Outdated.")).status).toBe(409);
  expect((await send("GET", path)).body).toEqual([
    { ...queue, id, version: 2, meaning: "New meaning." },
  ]);
  await send("DELETE", `/api/glossary/${id}`, { version: 2 });
  expect((await send("GET", path)).body).toEqual([]);
  expect((await send("POST", path, queue)).status).toBe(201);

  const events = await send("GET", `/api/glossary/${id}/history`);
  expect(events.body).toMatchObject([
    {
      action: "glossary.delete",
      detail: { from: { meaning: "New meaning." } },
    },
    {
      action: "glossary.edit",
      detail: { from: queue, to: { meaning: "New meaning." } },
    },
    { action: "glossary.add", detail: { to: queue } },
  ]);
});

const newLink = async (): Promise<string> =>
  (await send("POST", "/api/local/sign-in-link", undefined, local)).body.token;
const newToken = async (): Promise<{ id: string; token: string }> =>
  (await send("POST", "/api/local/tokens", { name: "Claude Code" }, local))
    .body;

test("auth.PERSON.1: a link signs in once, with a cookie scripts cannot read", async () => {
  const token = await newLink();
  const use = () => send("POST", "/api/sign-in", { token }, {});
  const first = await use();
  expect(first.status).toBe(200);
  for (const part of ["HttpOnly", "SameSite=Strict", "Path=/"]) {
    expect(first.cookie).toContain(part);
  }
  // Safari refuses a Secure cookie that comes over HTTP.
  expect(first.cookie).not.toContain("Secure");
  const overHttps = await app.request("https://planner.test/api/sign-in", {
    method: "POST",
    headers: { host: HOST, "content-type": "application/json" },
    body: JSON.stringify({ token: await newLink() }),
  });
  expect(overHttps.headers.get("set-cookie")).toContain("Secure");
  const mine = first.cookie?.split(";")[0] ?? "";
  const get = (headers: Headers) =>
    send("GET", "/api/projects", undefined, headers);
  expect((await get({ cookie: mine })).status).toBe(200);

  const second = await use();
  expect(second.status).toBe(401);
  expect(second.cookie).toBeNull();
  expect((await get({ cookie: `${mine}x` })).status).toBe(401);
  await db
    .update(sessions)
    .set({ expiresAt: new Date(0) })
    .where(eq(sessions.tokenHash, hashSecret(mine.split("=")[1] ?? "")));
  expect((await get({ cookie: mine })).status).toBe(401);
});

test("auth.PERSON.1: every route but the way in needs the cookie", async () => {
  const id = crypto.randomUUID();
  const open = ["GET /api/health", "POST /api/sign-in"];
  const routes = app.routes.filter(
    ({ method, path }) =>
      method !== "ALL" && !open.includes(`${method} ${path}`),
  );
  expect(routes.length).toBeGreaterThan(20);
  for (const { method, path } of routes) {
    const refused = await send(method, path.replace(":id", id), undefined, {});
    const expected = path.startsWith("/api/local/") ? 403 : 401;
    expect(`${path} ${refused.status}`).toBe(`${path} ${expected}`);
  }
});

test("auth.AGENT.1: only the hash is stored, and a revoked token stops at once", async () => {
  const { id, token } = await newToken();
  const headers = { authorization: `Bearer ${token}` };
  const get = () => send("GET", "/api/projects", undefined, headers);
  expect((await get()).status).toBe(200);
  const stored = await db.select().from(agentTokens);
  expect(JSON.stringify(stored)).not.toContain(token);
  expect(JSON.stringify(await db.select().from(auditEvents))).not.toContain(
    token,
  );
  const path = `/api/local/tokens/${id}/revoke`;
  expect((await send("POST", path, undefined, local)).status).toBe(200);
  expect((await get()).status).toBe(401);
  const list = await send("GET", "/api/local/tokens", undefined, local);
  expect(
    list.body.find((item: { id: string }) => item.id === id).revokedAt,
  ).not.toBeNull();
});

test("auth.AGENT.3: the list never holds a token, and agents cannot read it", async () => {
  const { id, token } = (await send("POST", "/api/tokens", { name: "A" })).body;
  const list = (await send("GET", "/api/tokens")).body;
  expect(list).toContainEqual(expect.objectContaining({ id, name: "A" }));
  expect(JSON.stringify(list)).not.toContain(token);
  const headers = { authorization: `Bearer ${token}` };
  const asked = await send("GET", "/api/tokens", undefined, headers);
  expect(asked.status).toBe(403);
});

test("auth.AGENT.2: an agent cannot approve, even with a person's cookie", async () => {
  const { plan, view } = await setUp();
  const { version } = (await view()).draft;
  const revision = (
    await send("POST", `/api/plans/${plan}/revisions`, { version })
  ).body.id;
  const { id, token } = await newToken();
  const headers = { cookie, authorization: `Bearer ${token}` };
  const path = `/api/revisions/${revision}/approvals`;
  const refused = await send("POST", path, undefined, headers);
  expect(refused.status).toBe(403);
  expect(refused.body.code).toBe("forbidden");
  expect(() =>
    approveRevision(db, { kind: "agent", id }, signer, revision),
  ).toThrow("Only a person");
  expect((await view()).revisions[0]?.approvals).toEqual([]);

  // No route here changes anything for an agent, now or when one is added.
  for (const { method, path } of app.routes) {
    if (["GET", "ALL"].includes(method) || /sign-in|local/.test(path)) continue;
    const answer = await send(
      method,
      path.replace(":id", revision),
      undefined,
      headers,
    );
    expect(`${method} ${path} ${answer.status}`).toBe(`${method} ${path} 403`);
  }
});

test("auth.LOCAL.1: a foreign Host or Origin is refused everywhere", async () => {
  const get = (headers: Headers, path = "/api/projects") =>
    send("GET", path, undefined, { cookie, ...headers });
  expect((await get({ origin: `http://${HOST}` })).status).toBe(200);
  for (const headers of [
    { host: "evil.example" },
    { host: "evil.example:4317" },
    { host: "127.0.0.1:9999" },
    { host: "" },
    { origin: "https://evil.example" },
    { origin: "http://127.0.0.1:9999" },
    { origin: `https://${HOST}` },
    { origin: "null" },
  ]) {
    expect((await get(headers)).status).toBe(403);
    expect((await get(headers, "/api/health")).status).toBe(403);
  }
});

test("approve.SIGN.1: an approval counts only while its signature fits", async () => {
  const { project, plan, view } = await setUp();
  const { version } = (await view()).draft;
  const revision = (
    await send("POST", `/api/plans/${plan}/revisions`, { version })
  ).body.id;
  await send("POST", `/api/revisions/${revision}/approvals`);
  await send("PATCH", `/api/projects/${project}`, { name: "Renamed" });
  await send("PATCH", "/api/person", { name: "Someone" });
  const approvals = async () => (await view()).revisions[0]?.approvals;
  expect(await approvals()).toMatchObject([{ approver: "Someone" }]);
  await send("PATCH", "/api/person", { name: "You" });

  // Someone who edits the database cannot make an approval.
  await db.execute(sql`
    UPDATE approvals SET approved_at = approved_at + interval '1 day'
    WHERE revision_id = ${revision}`);
  expect(await approvals()).toEqual([]);
});

const STEP = "notifications.ACCESS.1";

/** Approves a revision and connects a repository with code for one step. */
async function withRepository(at: { project: string; plan: string }) {
  const root = await mkdtemp(join(folder, "repository-"));
  await promisify(execFile)("git", ["init", "-q", root]);
  await writeFile(
    join(root, "planner.json"),
    JSON.stringify({ project: at.project }),
  );
  await writeFile(join(root, "a.ts"), `// ${STEP}\nexport const a = 1;\n`);
  await connectFolder(db, me, at.project, root);
  return root;
}

type SetUp = Awaited<ReturnType<typeof setUp>> & {
  draft: PlanView["draft"];
  revision: string;
  thread: string;
  term: string;
  suggestion: string;
  fingerprints: string[];
  link: string;
  token: string;
};
/** One valid request for each route that changes something. */
const writes: Record<
  string,
  {
    action: string;
    path: (at: SetUp) => string;
    body?: (at: SetUp) => unknown;
    headers?: Headers;
  }
> = {
  "PATCH /api/person": {
    action: "person.rename",
    path: () => "/api/person",
    body: () => ({ name: "You" }),
  },
  "POST /api/projects": {
    action: "project.create",
    path: () => "/api/projects",
    body: () => ({ name: "New" }),
  },
  "PATCH /api/projects/:id": {
    action: "project.rename",
    path: ({ project }) => `/api/projects/${project}`,
    body: () => ({ name: "Renamed" }),
  },
  "POST /api/projects/:id/plans": {
    action: "plan.create",
    path: ({ project }) => `/api/projects/${project}/plans`,
    body: () => ({ feature: "billing", title: "Billing" }),
  },
  "POST /api/projects/:id/import": {
    action: "plan.import",
    path: ({ project }) => `/api/projects/${project}/import`,
    body: ({ draft }) => ({ file, replaceVersion: draft.version }),
  },
  "PUT /api/plans/:id/draft": {
    action: "draft.save",
    path: ({ plan }) => `/api/plans/${plan}/draft`,
    body: ({ draft }) => draft,
  },
  "DELETE /api/plans/:id": {
    action: "plan.delete",
    path: ({ plan }) => `/api/plans/${plan}`,
  },
  "PATCH /api/plans/:id": {
    action: "plan.archive",
    path: ({ plan }) => `/api/plans/${plan}`,
    body: () => ({ archived: true }),
  },
  "POST /api/plans/:id/discard": {
    action: "draft.discard",
    path: ({ plan }) => `/api/plans/${plan}/discard`,
    body: ({ draft }) => ({ version: draft.version }),
  },
  "POST /api/plans/:id/revisions": {
    action: "revision.submit",
    path: ({ plan }) => `/api/plans/${plan}/revisions`,
    body: ({ draft }) => ({ version: draft.version }),
  },
  "POST /api/revisions/:id/approvals": {
    action: "revision.approve",
    path: ({ revision }) => `/api/revisions/${revision}/approvals`,
  },
  "POST /api/plans/:id/threads": {
    action: "comment.start",
    path: ({ plan }) => `/api/plans/${plan}/threads`,
    body: () => ({ target: { kind: "node", id: "api" }, text: "Hi" }),
  },
  "POST /api/threads/:id/comments": {
    action: "comment.reply",
    path: ({ thread }) => `/api/threads/${thread}/comments`,
    body: () => ({ text: "Hello" }),
  },
  "PATCH /api/threads/:id": {
    action: "comment.resolve",
    path: ({ thread }) => `/api/threads/${thread}`,
    body: () => ({ resolved: true }),
  },
  "POST /api/sign-in": {
    action: "session.start",
    path: () => "/api/sign-in",
    body: ({ link }) => ({ token: link }),
    headers: {},
  },
  "POST /api/local/sign-in-link": {
    action: "session.link",
    path: () => "/api/local/sign-in-link",
    headers: local,
  },
  "POST /api/local/projects": {
    action: "project.create",
    path: () => "/api/local/projects",
    body: () => ({ name: "Cloned", id: crypto.randomUUID() }),
    headers: local,
  },
  "POST /api/local/tokens": {
    action: "token.create",
    path: () => "/api/local/tokens",
    body: () => ({ name: "Claude Code" }),
    headers: local,
  },
  "POST /api/local/tokens/:id/revoke": {
    action: "token.revoke",
    path: ({ token }) => `/api/local/tokens/${token}/revoke`,
    headers: local,
  },
  "DELETE /api/projects/:id": {
    action: "project.delete",
    path: ({ project }) => `/api/projects/${project}`,
  },
  "POST /api/tokens": {
    action: "token.create",
    path: () => "/api/tokens",
    body: () => ({ name: "Claude Code" }),
  },
  "DELETE /api/tokens/:id": {
    action: "token.revoke",
    path: ({ token }) => `/api/tokens/${token}`,
  },
  "POST /api/projects/:id/glossary": {
    action: "glossary.add",
    path: ({ project }) => `/api/projects/${project}/glossary`,
    body: () => ({ term: "Topic", meaning: "A stream.", otherNames: [] }),
  },
  "PUT /api/glossary/:id": {
    action: "glossary.edit",
    path: ({ term }) => `/api/glossary/${term}`,
    body: () => ({ version: 1, entry: queue }),
  },
  "DELETE /api/glossary/:id": {
    action: "glossary.delete",
    path: ({ term }) => `/api/glossary/${term}`,
    body: () => ({ version: 1 }),
  },
  "POST /api/plans/:id/export": {
    action: "plan.export",
    path: ({ plan }) => `/api/plans/${plan}/export`,
  },
  "POST /api/plans/:id/accept": {
    action: "step.accept",
    path: ({ plan }) => `/api/plans/${plan}/accept`,
    body: ({ fingerprints }) => ({ step: STEP, fingerprints }),
  },
  "PUT /api/local/projects/:id/folder": {
    action: "project.connect",
    path: ({ project }) => `/api/local/projects/${project}/folder`,
    body: () => ({ folder: "/somewhere" }),
    headers: local,
  },
  "POST /api/suggestions/:id/accept": {
    action: "glossary.add",
    path: ({ suggestion }) => `/api/suggestions/${suggestion}/accept`,
  },
  "DELETE /api/suggestions/:id": {
    action: "glossary.dismiss",
    path: ({ suggestion }) => `/api/suggestions/${suggestion}`,
  },
};

describe("server.STORE.3: every write route records one event", () => {
  test("every write route has a case below", () => {
    const routes = app.routes
      .filter(({ method }) => method !== "GET" && method !== "ALL")
      .map(({ method, path }) => `${method} ${path}`);
    expect(Object.keys(writes).sort()).toEqual([...new Set(routes)].sort());
  });

  test.each(Object.entries(writes))("%s", async (route, write) => {
    const at = await setUp();
    let { draft } = await at.view();
    const submit = () =>
      send("POST", `/api/plans/${at.plan}/revisions`, {
        version: draft.version,
      });
    const revision = (await submit()).body.id;
    if (write.action === "revision.submit") {
      await send("PUT", `/api/plans/${at.plan}/draft`, {
        version: draft.version,
        plan: { ...draft.plan, title: "New" },
      });
      ({ draft } = await at.view());
    }
    const started = await send("POST", `/api/plans/${at.plan}/threads`, {
      target: { kind: "node", id: "api" },
      text: "Hi",
    });
    const added = await send(
      "POST",
      `/api/projects/${at.project}/glossary`,
      queue,
    );
    if (/export|accept$/.test(route) && route.includes("/plans/")) {
      await approveRevision(db, me, signer, revision);
      await withRepository(at);
    }
    const trace = await tracePlan(db, at.plan);
    const token = (await newToken()).id;
    const suggested = await suggestTerm(
      db,
      { kind: "agent", id: token },
      at.project,
      { term: "Topic", meaning: "A stream.", otherNames: [] },
    );
    const all = {
      ...at,
      draft,
      revision,
      thread: started.body.id,
      term: added.body.id,
      link: await newLink(),
      suggestion: suggested.id,
      fingerprints: trace.steps[STEP]?.fingerprints ?? [],
      token,
    };

    const before = await db.select().from(auditEvents);
    const known = new Set(before.map((event) => event.id));
    const method = route.split(" ")[0] ?? "";
    const done = await send(
      method,
      write.path(all),
      write.body?.(all),
      write.headers,
    );
    expect(done.status).toBeLessThan(300);
    const after = await db.select().from(auditEvents);
    const events = after.filter((event) => !known.has(event.id));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      action: write.action,
      actorKind: "person",
      actorId: me.id,
      createdAt: expect.any(Date),
    });
  });

  test("a refused change records nothing, and the project shows its events", async () => {
    const { project, plan } = await setUp();
    await send("PUT", `/api/plans/${plan}/draft`, {
      version: 99,
      plan: { ...file.plan, project },
    });
    const path = `/api/projects/${project}/events`;
    const events: AuditEvent[] = (await send("GET", path)).body;
    expect(events.map((event) => event.action)).toEqual([
      "plan.import",
      "project.create",
    ]);
  });
});

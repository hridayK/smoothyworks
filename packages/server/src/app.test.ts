import {
  type AuditEvent,
  type PlanView,
  type ProjectSummary,
  parsePlanFile,
} from "@planner/schema";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import example from "../../../examples/notifications.json" with {
  type: "json",
};
import { createApp } from "./app.ts";
import type { Actor } from "./audit.ts";
import { type Database, openDatabase } from "./database.ts";
import { localPerson } from "./projects.ts";
import { auditEvents } from "./tables.ts";

const parsed = parsePlanFile(example);
if (!parsed.ok) throw new Error("The example is not valid.");
const file = parsed.file;

let db: Database;
let close: () => Promise<void>;
let app: ReturnType<typeof createApp>;
let me: Actor;

beforeAll(async () => {
  ({ db, close } = await openDatabase("memory"));
  me = { kind: "person", id: (await localPerson(db)).id };
  app = createApp(db, me);
});
afterAll(() => close());

async function send(method: string, path: string, body?: unknown) {
  const response = await app.request(path, {
    method,
    ...(body !== undefined && {
      body: JSON.stringify(body),
      headers: { "Content-Type": "application/json" },
    }),
  });
  return { status: response.status, body: JSON.parse(await response.text()) };
}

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
  expect(await save("First tab")).toEqual({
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
  expect(done).toEqual({ status: 201, body: { id: plan } });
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
  const text = await app.request("/api/projects", { method: "POST" });
  expect(text.status).toBe(400);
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

type SetUp = Awaited<ReturnType<typeof setUp>> & {
  draft: PlanView["draft"];
  revision: string;
  thread: string;
  term: string;
};
/** One valid request for each route that changes something. */
const writes: Record<
  string,
  { action: string; path: (at: SetUp) => string; body?: (at: SetUp) => unknown }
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
    const all = {
      ...at,
      draft,
      revision,
      thread: started.body.id,
      term: added.body.id,
    };

    const before = await db.select().from(auditEvents);
    const known = new Set(before.map((event) => event.id));
    const method = route.split(" ")[0] ?? "";
    const done = await send(method, write.path(all), write.body?.(all));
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

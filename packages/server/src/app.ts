import { type ApiProblem, PRODUCT_NAME, requests } from "@planner/schema";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { type Actor, listEvents } from "./audit.ts";
import { replyToThread, resolveThread, startThread } from "./comments.ts";
import type { Database } from "./database.ts";
import {
  addTerm,
  deleteTerm,
  listTerms,
  termHistory,
  updateTerm,
} from "./glossary.ts";
import {
  approveRevision,
  createPlan,
  discardDraft,
  getPlan,
  getRevision,
  importPlan,
  saveDraft,
  submitDraft,
} from "./plans.ts";
import { notFound, Problem } from "./problem.ts";
import {
  createProject,
  getPerson,
  getProject,
  listProjects,
  renamePerson,
  renameProject,
} from "./projects.ts";

async function read<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw new Problem(400, {
      code: "invalid",
      message: "The request is not JSON.",
    });
  }
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const errors = result.error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
  throw new Problem(400, {
    code: "invalid",
    message: errors[0]?.message ?? "The request is not valid.",
    errors,
  });
}

/** The ID in the address. Anything that is not an ID cannot be found. */
function idOf(c: Context, what: string): string {
  const id = z.uuid().safeParse(c.req.param("id"));
  if (!id.success) throw notFound(what);
  return id.data;
}

// server.API.1
export function createApp(db: Database, actor: Actor) {
  const app = new Hono();

  app.onError((error, c) => {
    if (error instanceof Problem) return c.json(error.body, error.status);
    console.error(error);
    const body: ApiProblem = {
      code: "failed",
      message: "Something went wrong on the server. Nothing was changed.",
    };
    return c.json(body, 500);
  });

  app.get("/api/health", (c) => c.json({ name: PRODUCT_NAME }));

  app.get("/api/person", async (c) => c.json(await getPerson(db, actor.id)));
  app.patch("/api/person", async (c) => {
    const { name } = await read(c, requests.name);
    return c.json(await renamePerson(db, actor, name));
  });

  app.get("/api/projects", async (c) => c.json(await listProjects(db)));
  app.post("/api/projects", async (c) => {
    const { name } = await read(c, requests.name);
    return c.json(await createProject(db, actor, name), 201);
  });
  app.patch("/api/projects/:id", async (c) => {
    const { name } = await read(c, requests.name);
    return c.json(await renameProject(db, actor, idOf(c, "project"), name));
  });
  app.get("/api/projects/:id/events", async (c) => {
    const { id } = await getProject(db, idOf(c, "project"));
    return c.json(await listEvents(db, id));
  });

  app.post("/api/projects/:id/plans", async (c) => {
    const plan = await read(c, requests.newPlan);
    return c.json(await createPlan(db, actor, idOf(c, "project"), plan), 201);
  });
  app.post("/api/projects/:id/import", async (c) => {
    const { file, replaceVersion } = await read(c, requests.importPlan);
    const id = idOf(c, "project");
    return c.json(await importPlan(db, actor, id, file, replaceVersion), 201);
  });

  app.get("/api/plans/:id", async (c) =>
    c.json(await getPlan(db, idOf(c, "plan"))),
  );
  app.put("/api/plans/:id/draft", async (c) => {
    const { version, plan } = await read(c, requests.saveDraft);
    return c.json(await saveDraft(db, actor, idOf(c, "plan"), version, plan));
  });
  app.post("/api/plans/:id/discard", async (c) => {
    const { version } = await read(c, requests.atVersion);
    return c.json(await discardDraft(db, actor, idOf(c, "plan"), version));
  });
  app.post("/api/plans/:id/revisions", async (c) => {
    const { version } = await read(c, requests.atVersion);
    return c.json(await submitDraft(db, actor, idOf(c, "plan"), version), 201);
  });

  app.get("/api/revisions/:id", async (c) =>
    c.json(await getRevision(db, idOf(c, "revision"))),
  );
  app.post("/api/revisions/:id/approvals", async (c) =>
    c.json(await approveRevision(db, actor, idOf(c, "revision")), 201),
  );

  app.post("/api/plans/:id/threads", async (c) => {
    const { target, text } = await read(c, requests.newThread);
    const id = idOf(c, "plan");
    return c.json(await startThread(db, actor, id, target, text), 201);
  });
  app.post("/api/threads/:id/comments", async (c) => {
    const { text } = await read(c, requests.newComment);
    const id = idOf(c, "comment thread");
    return c.json(await replyToThread(db, actor, id, text), 201);
  });
  app.patch("/api/threads/:id", async (c) => {
    const { resolved } = await read(c, requests.resolve);
    const id = idOf(c, "comment thread");
    return c.json(await resolveThread(db, actor, id, resolved));
  });

  app.get("/api/projects/:id/glossary", async (c) =>
    c.json(await listTerms(db, idOf(c, "project"))),
  );
  app.post("/api/projects/:id/glossary", async (c) => {
    const entry = await read(c, requests.newTerm);
    return c.json(await addTerm(db, actor, idOf(c, "project"), entry), 201);
  });
  app.get("/api/glossary/:id/history", async (c) =>
    c.json(await termHistory(db, idOf(c, "term"))),
  );
  app.put("/api/glossary/:id", async (c) => {
    const { version, entry } = await read(c, requests.editTerm);
    return c.json(await updateTerm(db, actor, idOf(c, "term"), version, entry));
  });
  app.delete("/api/glossary/:id", async (c) => {
    const { version } = await read(c, requests.atVersion);
    return c.json(await deleteTerm(db, actor, idOf(c, "term"), version));
  });

  app.all("/api/*", () => {
    throw notFound("address");
  });
  return app;
}

import { type ApiProblem, PRODUCT_NAME, requests } from "@planner/schema";
import { type Context, Hono } from "hono";
import { setCookie } from "hono/cookie";
import { z } from "zod";
import {
  createAgentToken,
  listAgentTokens,
  revokeAgentToken,
} from "./agentTokens.ts";
import { type Actor, change, listEvents } from "./audit.ts";
import { readBackup } from "./backup.ts";
import { replyToThread, resolveThread, startThread } from "./comments.ts";
import type { Database } from "./database.ts";
import {
  acceptSuggestion,
  addTerm,
  deleteTerm,
  dismissSuggestion,
  listSuggestions,
  listTerms,
  termHistory,
  updateTerm,
} from "./glossary.ts";
import {
  agentOf,
  agentsOnlyRead,
  authenticate,
  type Env,
  notFromNetwork,
  onlyLocal,
  SESSION_COOKIE,
} from "./guard.ts";
import { mcpHandler } from "./mcp.ts";
import {
  createPlan,
  discardDraft,
  getPlan,
  getRevision,
  importPlan,
  saveDraft,
  submitDraft,
} from "./plans.ts";
import { forbidden, notFound, Problem } from "./problem.ts";
import {
  createProject,
  getPerson,
  getProject,
  listProjects,
  renamePerson,
  renameProject,
} from "./projects.ts";
import { archivePlan, deletePlan, deleteProject } from "./removal.ts";
import {
  acceptStep,
  approveAndSave,
  connectFolder,
  describeRepository,
  exportPlan,
  tracePlan,
} from "./repository.ts";
import { sameSecret } from "./secrets.ts";
import { createSession, SESSION_DAYS, SignInLinks } from "./signIn.ts";
import type { Signer } from "./signing.ts";
import { mayEdit } from "./work.ts";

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

export type AppOptions = {
  db: Database;
  /** The person who uses this computer. */
  personId: string;
  /** The names and ports this server answers to, such as "127.0.0.1:4317". */
  hosts: () => readonly string[];
  /** Known only to programs that can read this user's files. */
  secret: string;
  /** Signs approvals in the name of that person. */
  signer: Signer;
};

// server.API.1
export function createApp({ db, personId, hosts, secret, signer }: AppOptions) {
  const app = new Hono<Env>();
  const links = new SignInLinks();
  const local: Actor = { kind: "person", id: personId };

  app.use("*", onlyLocal(hosts));
  app.use("/mcp", notFromNetwork);
  app.use("/api/local/*", notFromNetwork);
  app.post("/api/tokens", notFromNetwork);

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

  app.post("/api/sign-in", async (c) => {
    const { token } = await read(c, requests.signIn);
    if (!links.use(token)) {
      throw new Problem(401, {
        code: "signed-out",
        message: "This link was already used, or is out of date.",
      });
    }
    setCookie(c, SESSION_COOKIE, await createSession(db, personId), {
      httpOnly: true,
      // Safari refuses Secure cookies over HTTP, even from this computer.
      secure: new URL(c.req.url).protocol === "https:",
      sameSite: "Strict",
      path: "/",
      maxAge: SESSION_DAYS * 24 * 60 * 60,
    });
    return c.json({ id: personId });
  });

  // For the command line, which proves it can read this user's files.
  app.use("/api/local/*", async (c, next) => {
    if (!sameSecret(c.req.header("x-planner-secret") ?? "", secret)) {
      throw forbidden("Only the command line can do this.");
    }
    await next();
  });
  app.post("/api/local/sign-in-link", async (c) => {
    const phone = c.req.query("for") === "phone";
    const token = phone ? links.createShort() : links.create();
    return c.json(
      await change(db, local, async () => ({
        result: { token },
        event: { action: "session.link", subjectId: personId },
      })),
      201,
    );
  });
  app.get("/api/local/tokens", async (c) => c.json(await listAgentTokens(db)));
  app.post("/api/local/tokens", async (c) => {
    const { name } = await read(c, requests.name);
    return c.json(await createAgentToken(db, local, name), 201);
  });
  app.post("/api/local/tokens/:id/revoke", async (c) =>
    c.json(await revokeAgentToken(db, local, idOf(c, "active token"))),
  );

  // backup.DATA.1
  app.get("/api/local/backup", async (c) => c.json(await readBackup(db)));

  // agent.INIT.1
  app.get("/api/local/projects", async (c) => c.json(await listProjects(db)));
  app.post("/api/local/projects", async (c) => {
    const { name, id } = await read(c, requests.newProject);
    return c.json(await createProject(db, local, name, id), 201);
  });

  app.put("/api/local/projects/:id/folder", async (c) => {
    const { folder } = await read(c, requests.folder);
    return c.json(await connectFolder(db, local, idOf(c, "project"), folder));
  });

  // agent.HOOK.1
  app.get("/api/local/may-edit", async (c) => {
    const place = requests.mayEdit.safeParse(c.req.query());
    if (!place.success) throw notFound("branch");
    const { commit, ...rest } = place.data;
    return c.json(await mayEdit(db, rest, commit));
  });

  // mcp.TOOLS.1
  const mcp = mcpHandler({
    db,
    linkTo: (planId) => `http://${hosts()[0]}/plans/${planId}`,
  });
  app.all("/mcp", async (c) => mcp(c.req.raw, await agentOf(db, c)));

  // Everything below needs someone who is signed in.
  app.use("/api/*", authenticate(db), agentsOnlyRead);

  app.get("/api/person", async (c) =>
    c.json(await getPerson(db, c.get("actor").id)),
  );
  app.patch("/api/person", async (c) => {
    const { name } = await read(c, requests.name);
    return c.json(await renamePerson(db, c.get("actor"), name));
  });

  // auth.AGENT.3
  app.get("/api/tokens", async (c) => {
    if (c.get("actor").kind !== "person") {
      throw forbidden("Only a person can see the tokens.");
    }
    return c.json(await listAgentTokens(db));
  });
  app.post("/api/tokens", async (c) => {
    const { name } = await read(c, requests.name);
    return c.json(await createAgentToken(db, c.get("actor"), name), 201);
  });
  app.delete("/api/tokens/:id", async (c) =>
    c.json(await revokeAgentToken(db, c.get("actor"), idOf(c, "active token"))),
  );

  app.get("/api/projects", async (c) => c.json(await listProjects(db)));
  app.post("/api/projects", async (c) => {
    const { name } = await read(c, requests.name);
    return c.json(await createProject(db, c.get("actor"), name), 201);
  });
  app.patch("/api/projects/:id", async (c) => {
    const { name } = await read(c, requests.name);
    return c.json(
      await renameProject(db, c.get("actor"), idOf(c, "project"), name),
    );
  });
  app.delete("/api/projects/:id", async (c) =>
    c.json(await deleteProject(db, c.get("actor"), idOf(c, "project"))),
  );
  app.get("/api/projects/:id/events", async (c) => {
    const { id } = await getProject(db, idOf(c, "project"));
    return c.json(await listEvents(db, id));
  });

  app.post("/api/projects/:id/plans", async (c) => {
    const plan = await read(c, requests.newPlan);
    return c.json(
      await createPlan(db, c.get("actor"), idOf(c, "project"), plan),
      201,
    );
  });
  app.post("/api/projects/:id/import", async (c) => {
    const { file, replaceVersion } = await read(c, requests.importPlan);
    const id = idOf(c, "project");
    return c.json(
      await importPlan(db, c.get("actor"), id, file, replaceVersion),
      201,
    );
  });

  app.get("/api/plans/:id", async (c) =>
    c.json(await getPlan(db, idOf(c, "plan"))),
  );
  app.put("/api/plans/:id/draft", async (c) => {
    const { version, plan } = await read(c, requests.saveDraft);
    return c.json(
      await saveDraft(db, c.get("actor"), idOf(c, "plan"), version, plan),
    );
  });
  app.delete("/api/plans/:id", async (c) =>
    c.json(await deletePlan(db, c.get("actor"), idOf(c, "plan"))),
  );
  app.patch("/api/plans/:id", async (c) => {
    const { archived } = await read(c, requests.archive);
    return c.json(
      await archivePlan(db, c.get("actor"), idOf(c, "plan"), archived),
    );
  });
  app.post("/api/plans/:id/discard", async (c) => {
    const { version } = await read(c, requests.atVersion);
    return c.json(
      await discardDraft(db, c.get("actor"), idOf(c, "plan"), version),
    );
  });
  app.post("/api/plans/:id/revisions", async (c) => {
    const { version } = await read(c, requests.atVersion);
    return c.json(
      await submitDraft(db, c.get("actor"), idOf(c, "plan"), version),
      201,
    );
  });

  app.get("/api/revisions/:id", async (c) =>
    c.json(await getRevision(db, idOf(c, "revision"))),
  );
  app.post("/api/revisions/:id/approvals", async (c) =>
    c.json(
      await approveAndSave(db, c.get("actor"), signer, idOf(c, "revision")),
      201,
    ),
  );

  app.get("/api/plans/:id/repository", async (c) =>
    c.json(await describeRepository(db, idOf(c, "plan"))),
  );
  app.post("/api/plans/:id/export", async (c) =>
    c.json(await exportPlan(db, c.get("actor"), idOf(c, "plan")), 201),
  );
  app.get("/api/plans/:id/trace", async (c) =>
    c.json(await tracePlan(db, idOf(c, "plan"))),
  );
  app.post("/api/plans/:id/accept", async (c) => {
    const seen = await read(c, requests.accept);
    const id = idOf(c, "plan");
    return c.json(await acceptStep(db, c.get("actor"), signer, id, seen), 201);
  });

  app.post("/api/plans/:id/threads", async (c) => {
    const { target, text } = await read(c, requests.newThread);
    const id = idOf(c, "plan");
    return c.json(await startThread(db, c.get("actor"), id, target, text), 201);
  });
  app.post("/api/threads/:id/comments", async (c) => {
    const { text } = await read(c, requests.newComment);
    const id = idOf(c, "comment thread");
    return c.json(await replyToThread(db, c.get("actor"), id, text), 201);
  });
  app.patch("/api/threads/:id", async (c) => {
    const { resolved } = await read(c, requests.resolve);
    const id = idOf(c, "comment thread");
    return c.json(await resolveThread(db, c.get("actor"), id, resolved));
  });

  app.get("/api/projects/:id/glossary", async (c) =>
    c.json(await listTerms(db, idOf(c, "project"))),
  );
  app.post("/api/projects/:id/glossary", async (c) => {
    const entry = await read(c, requests.newTerm);
    return c.json(
      await addTerm(db, c.get("actor"), idOf(c, "project"), entry),
      201,
    );
  });
  app.get("/api/glossary/:id/history", async (c) =>
    c.json(await termHistory(db, idOf(c, "term"))),
  );
  app.put("/api/glossary/:id", async (c) => {
    const { version, entry } = await read(c, requests.editTerm);
    return c.json(
      await updateTerm(db, c.get("actor"), idOf(c, "term"), version, entry),
    );
  });
  app.delete("/api/glossary/:id", async (c) => {
    const { version } = await read(c, requests.atVersion);
    return c.json(
      await deleteTerm(db, c.get("actor"), idOf(c, "term"), version),
    );
  });

  // glossary.AGENT.1
  app.get("/api/projects/:id/suggestions", async (c) =>
    c.json(await listSuggestions(db, idOf(c, "project"))),
  );
  app.post("/api/suggestions/:id/accept", async (c) =>
    c.json(
      await acceptSuggestion(db, c.get("actor"), idOf(c, "suggestion")),
      201,
    ),
  );
  app.delete("/api/suggestions/:id", async (c) =>
    c.json(await dismissSuggestion(db, c.get("actor"), idOf(c, "suggestion"))),
  );

  app.all("/api/*", () => {
    throw notFound("address");
  });
  return app;
}

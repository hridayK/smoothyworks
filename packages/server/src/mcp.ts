import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import {
  asProposal,
  FEATURE_PATTERN,
  PRODUCT_NAME,
  proposalShape,
  requestedChanges,
  termSchema,
} from "@planner/schema";
import { z } from "zod";
import type { Actor } from "./audit.ts";
import { listThreads, replyToThread } from "./comments.ts";
import type { Database } from "./database.ts";
import { listTerms, suggestTerm } from "./glossary.ts";
import { getPlan, proposeRevision, readPlan } from "./plans.ts";
import { Problem } from "./problem.ts";
import { tracePlan } from "./repository.ts";
import { searchPlans } from "./search.ts";
import { declarePatch, startPlan } from "./work.ts";

type Options = {
  db: Database;
  /** The address of a plan in the browser. */
  linkTo: (planId: string) => string;
};

const words = z.string().trim().min(1, "This cannot be empty.");
const projectId = z
  .uuid('Use the "project" value from planner.json in the repository.')
  .describe('The "project" value from planner.json in the repository.');
const planId = z.uuid("Use the planId that start_plan or search_plans gave.");
const branch = words.describe(
  'The Git branch you work on, from "git branch --show-current".',
);

/** Runs a tool. A problem becomes an answer that says what to do about it. */
async function answer(work: () => Promise<unknown>) {
  try {
    const text = JSON.stringify(await work(), null, 1);
    return { content: [{ type: "text" as const, text }] };
  } catch (error) {
    let text = "Something went wrong on the server. Nothing was changed.";
    if (error instanceof Problem) {
      const { message, errors = [] } = error.body;
      text = [
        message,
        ...errors.map(({ path, message }) => `- ${path}: ${message}`),
      ].join("\n");
    } else {
      console.error(error);
    }
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

const reads = { readOnlyHint: true };
const adds = { readOnlyHint: false, destructiveHint: false };

// mcp.TOOLS.1
/** The tools an agent has. None of them approves or removes anything. */
function serverFor(actor: Actor, { db, linkTo }: Options) {
  const server = new McpServer({ name: PRODUCT_NAME, version: "1.0.0" });

  server.registerTool(
    "search_plans",
    {
      description:
        "Find earlier plans and decisions to reuse. Call this before you draft a plan.",
      inputSchema: z.strictObject({
        projectId: projectId.optional(),
        query: z
          .string()
          .describe("Words to look for. Leave it empty to list every plan."),
      }),
      annotations: reads,
    },
    ({ projectId, query }) =>
      answer(async () => ({
        plans: (await searchPlans(db, projectId, query)).map((plan) => ({
          ...plan,
          link: linkTo(plan.planId),
        })),
      })),
  );

  server.registerTool(
    "start_plan",
    {
      description:
        "Start work on a feature in the current branch, and get the link to its plan. If the feature already has a plan, that plan is used again. Then send the plan with propose_revision.",
      inputSchema: z.strictObject({
        projectId,
        branch,
        feature: z
          .string()
          .regex(
            FEATURE_PATTERN,
            'Start with a lowercase letter, then use lowercase letters, numbers and hyphens, such as "notifications".',
          )
          .describe(
            "A short name that never changes. Every step ID starts with it.",
          ),
        title: words,
      }),
      annotations: adds,
    },
    (input) =>
      answer(async () => {
        const { planId, created } = await startPlan(db, actor, input);
        const { revision, approved } = await readPlan(db, planId);
        return {
          planId,
          link: linkTo(planId),
          revision,
          approved,
          next: created
            ? "Send the plan with propose_revision and basedOn 0."
            : "This feature already had a plan. Read it with get_plan before you change it.",
        };
      }),
  );

  server.registerTool(
    "propose_revision",
    {
      description:
        "Send a full plan for a person to review. Send every part each time, not only what changed. After this, share the link and stop until the person answers.",
      inputSchema: z.strictObject({
        planId,
        basedOn: z
          .int()
          .min(0)
          .describe(
            "The number of the revision you read before writing this, or 0 when there is none.",
          ),
        ...proposalShape,
      }),
      annotations: adds,
    },
    ({ planId, basedOn, ...proposal }) =>
      answer(async () => ({
        ...(await proposeRevision(db, actor, planId, basedOn, proposal)),
        approved: false,
        link: linkTo(planId),
        next: "Share the link and stop. Do not edit code until a person approves this revision.",
      })),
  );

  server.registerTool(
    "get_plan",
    {
      description:
        "Read the newest revision of a plan, whether it is approved or a person asked for changes, and the state of its steps.",
      inputSchema: z.strictObject({ planId }),
      annotations: reads,
    },
    ({ planId }) =>
      answer(async () => {
        const { plan, approved, revisionId, ...about } = await readPlan(
          db,
          planId,
        );
        const open = (await listThreads(db, planId)).filter(
          (thread) => !thread.resolved,
        );
        // What the code says only counts for the plan that is approved.
        const trace = approved ? await tracePlan(db, planId) : null;
        const state = approved ? "planned" : "not approved";
        const proposal = asProposal(plan);
        return {
          ...about,
          approved,
          // approve.REQUEST.1
          changesRequested:
            requestedChanges(open, revisionId ?? "")?.comments[0]?.text ?? null,
          openComments: open.length,
          link: linkTo(planId),
          plan: proposal,
          stepStates: Object.fromEntries(
            plan.steps.map((step) => [
              step.id,
              step.retired
                ? "retired"
                : (trace?.steps[step.id]?.state ?? state),
            ]),
          ),
        };
      }),
  );

  server.registerTool(
    "list_comments",
    {
      description:
        "Read the comments on a plan. Answer each open one with reply_comment, and change the plan where needed.",
      inputSchema: z.strictObject({
        planId,
        includeResolved: z.boolean().default(false),
      }),
      annotations: reads,
    },
    ({ planId, includeResolved }) =>
      answer(async () => {
        const { plan } = await readPlan(db, planId);
        const { revisions } = await getPlan(db, planId);
        const names = {
          node: new Map(plan.nodes.map(({ id, title }) => [id, title])),
          link: new Map(plan.links.map(({ id, label }) => [id, label])),
          step: new Map(plan.steps.map(({ id, text }) => [id, text])),
          revision: new Map(
            revisions.map(({ id, number }) => [id, `Revision ${number}`]),
          ),
        };
        const threads = await listThreads(db, planId);
        return {
          threads: threads
            .filter((thread) => includeResolved || !thread.resolved)
            .map(({ id, target, resolved, comments }) => ({
              threadId: id,
              about: {
                ...target,
                text: names[target.kind].get(target.id) ?? null,
              },
              resolved,
              comments: comments.map(({ author, text, createdAt }) => ({
                author,
                text,
                createdAt,
              })),
            })),
        };
      }),
  );

  server.registerTool(
    "reply_comment",
    {
      description:
        "Answer a comment. Say what you changed, or why you did not. Only a person can resolve it.",
      inputSchema: z.strictObject({
        threadId: z.uuid("Use a threadId from list_comments."),
        text: words,
      }),
      annotations: adds,
    },
    ({ threadId, text }) =>
      answer(async () => {
        await replyToThread(db, actor, threadId, text);
        return { sent: true };
      }),
  );

  server.registerTool(
    "declare_patch",
    {
      description:
        "Record that a change is too small for a plan. It allows edits in this branch until the next commit. Never use it for a new API, table, queue or permission.",
      inputSchema: z.strictObject({
        projectId,
        branch,
        commit: z
          .string()
          .regex(
            /^([0-9a-f]{40}|[0-9a-f]{64}|none)$/,
            'Use the full output of "git rev-parse HEAD", or "none" when the branch has no commits.',
          )
          .describe(
            'The full output of "git rev-parse HEAD", or "none" when the branch has no commits.',
          ),
        reason: words.describe("What changes, and why it needs no plan."),
      }),
      annotations: adds,
    },
    (input) =>
      answer(async () => {
        await declarePatch(db, actor, input);
        return { allowed: true, until: "the next commit on this branch" };
      }),
  );

  // glossary.AGENT.1
  server.registerTool(
    "get_glossary",
    {
      description:
        "Read what the words of this project mean. Call this before you draft a plan, and use these words in it.",
      inputSchema: z.strictObject({ projectId }),
      annotations: reads,
    },
    ({ projectId }) =>
      answer(async () => ({
        terms: (await listTerms(db, projectId)).map(
          ({ term, meaning, otherNames }) => ({ term, meaning, otherNames }),
        ),
      })),
  );

  server.registerTool(
    "suggest_term",
    {
      description:
        "Suggest a word for the glossary that may be unclear on a first read. It is added only when a person accepts it.",
      inputSchema: z.strictObject({
        projectId,
        term: words,
        meaning: words.describe("One or two plain sentences."),
        otherNames: z
          .array(words)
          .default([])
          .describe("Other words for the same thing, such as plurals."),
      }),
      annotations: adds,
    },
    ({ projectId, ...input }) =>
      answer(async () => {
        const entry = termSchema.safeParse(input);
        if (!entry.success) {
          throw new Problem(400, {
            code: "invalid",
            message: "The term was not suggested.",
            errors: entry.error.issues.map(({ path, message }) => ({
              path: path.join("."),
              message,
            })),
          });
        }
        await suggestTerm(db, actor, projectId, entry.data);
        return { suggested: true, next: "A person decides whether to add it." };
      }),
  );

  return server;
}

/** Answers MCP requests, each in the name of the agent that sent it. */
export function mcpHandler(options: Options) {
  const handler = createMcpHandler(({ authInfo }) => {
    if (!authInfo) throw new Error("An MCP request came without an agent.");
    return serverFor({ kind: "agent", id: authInfo.clientId }, options);
  });
  return (request: Request, agent: Actor) =>
    handler.fetch(request, {
      authInfo: { token: "", clientId: agent.id, scopes: [] },
    });
}

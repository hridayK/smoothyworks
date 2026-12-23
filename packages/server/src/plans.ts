import {
  contentHash,
  type Plan,
  type PlanFile,
  type PlanView,
  type RevisionSummary,
} from "@planner/schema";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import { addThreads, listThreads } from "./comments.ts";
import type { Database } from "./database.ts";
import { conflict, forbidden, notFound, Problem } from "./problem.ts";
import { getProject } from "./projects.ts";
import {
  approvals,
  drafts,
  people,
  plans,
  revisions,
  threads,
} from "./tables.ts";

const OUTDATED =
  "This plan was changed somewhere else after you opened it. Nothing was overwritten.";

async function findPlan(db: Database, id: string) {
  const [plan] = await db.select().from(plans).where(eq(plans.id, id));
  if (!plan) throw notFound("plan");
  return plan;
}

async function newestRevision(db: Database, planId: string) {
  const [newest] = await db
    .select()
    .from(revisions)
    .where(eq(revisions.planId, planId))
    .orderBy(desc(revisions.number))
    .limit(1);
  return newest;
}

/** Locks the draft, so nothing can change it until the transaction ends. */
async function lockDraft(tx: Database, planId: string, version: number) {
  const [draft] = await tx
    .select()
    .from(drafts)
    .where(eq(drafts.planId, planId))
    .for("update");
  if (!draft) throw notFound("plan");
  if (draft.version !== version) throw conflict(OUTDATED);
  return draft;
}

async function writeDraft(
  tx: Database,
  planId: string,
  version: number,
  content: Plan,
): Promise<number> {
  await lockDraft(tx, planId, version);
  const next = version + 1;
  await tx
    .update(drafts)
    .set({ content, version: next, updatedAt: new Date() })
    .where(eq(drafts.planId, planId));
  return next;
}

async function insertPlan(tx: Database, projectId: string, content: Plan) {
  const [plan] = await tx
    .insert(plans)
    .values({ projectId, feature: content.feature })
    .onConflictDoNothing()
    .returning();
  if (plan) await tx.insert(drafts).values({ planId: plan.id, content });
  return plan;
}

async function listRevisions(
  db: Database,
  planId: string,
): Promise<RevisionSummary[]> {
  const rows = await db
    .select({
      id: revisions.id,
      number: revisions.number,
      contentHash: revisions.contentHash,
      createdAt: revisions.createdAt,
    })
    .from(revisions)
    .where(eq(revisions.planId, planId))
    .orderBy(desc(revisions.number));
  if (rows.length === 0) return [];
  const approved = await db
    .select({
      revisionId: approvals.revisionId,
      approver: people.name,
      approvedAt: approvals.approvedAt,
    })
    .from(approvals)
    .innerJoin(people, eq(people.id, approvals.approverId))
    .where(
      inArray(
        approvals.revisionId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(approvals.approvedAt));
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    approvals: approved
      .filter((approval) => approval.revisionId === row.id)
      .map(({ approver, approvedAt }) => ({
        approver,
        approvedAt: approvedAt.toISOString(),
      })),
  }));
}

export async function getPlan(db: Database, id: string): Promise<PlanView> {
  const plan = await findPlan(db, id);
  const [draft] = await db.select().from(drafts).where(eq(drafts.planId, id));
  if (!draft) throw notFound("plan");
  const all = await listRevisions(db, id);
  return {
    id,
    project: await getProject(db, plan.projectId),
    draft: { version: draft.version, plan: draft.content },
    changed: all[0]?.contentHash !== (await contentHash(draft.content)),
    revisions: all,
    threads: await listThreads(db, id),
  };
}

export function createPlan(
  db: Database,
  actor: Actor,
  projectId: string,
  { feature, title }: { feature: string; title: string },
) {
  return change(db, actor, async (tx) => {
    await getProject(tx, projectId);
    const plan = await insertPlan(tx, projectId, {
      schemaVersion: 1,
      project: projectId,
      feature,
      title,
      summary: "",
      nodes: [],
      links: [],
      steps: [],
      decisions: [],
      layout: {},
    });
    if (!plan) {
      throw conflict(`This project already has a plan called "${feature}".`);
    }
    return {
      result: { id: plan.id },
      event: {
        action: "plan.create",
        subjectId: plan.id,
        projectId,
        planId: plan.id,
        detail: { feature, title },
      },
    };
  });
}

/** Adds a plan from a file, or replaces the draft and comments of one. */
export function importPlan(
  db: Database,
  actor: Actor,
  projectId: string,
  file: PlanFile,
  replaceVersion: number | undefined,
) {
  return change(db, actor, async (tx) => {
    await getProject(tx, projectId);
    const content: Plan = { ...file.plan, project: projectId };
    let plan = await insertPlan(tx, projectId, content);
    const replaced = !plan;
    if (!plan) {
      const [existing] = await tx
        .select({
          id: plans.id,
          version: drafts.version,
          content: drafts.content,
        })
        .from(plans)
        .innerJoin(drafts, eq(drafts.planId, plans.id))
        .where(
          and(
            eq(plans.projectId, projectId),
            eq(plans.feature, content.feature),
          ),
        );
      if (!existing) throw notFound("plan");
      if (replaceVersion === undefined) {
        throw new Problem(409, {
          code: "exists",
          message: `This project already has a plan called "${content.feature}".`,
          existing: {
            planId: existing.id,
            title: existing.content.title,
            version: existing.version,
          },
        });
      }
      await writeDraft(tx, existing.id, replaceVersion, content);
      await tx.delete(threads).where(eq(threads.planId, existing.id));
      plan = await findPlan(tx, existing.id);
    }
    await addThreads(tx, actor, plan.id, file.comments);
    return {
      result: { id: plan.id },
      event: {
        action: "plan.import",
        subjectId: plan.id,
        projectId,
        planId: plan.id,
        detail: { replaced, threads: file.comments.length },
      },
    };
  });
}

// server.API.1
/** Saves the draft, unless it was changed since the given version. */
export function saveDraft(
  db: Database,
  actor: Actor,
  planId: string,
  version: number,
  content: Plan,
) {
  return change(db, actor, async (tx) => {
    const plan = await findPlan(tx, planId);
    if (
      content.feature !== plan.feature ||
      content.project !== plan.projectId
    ) {
      throw new Problem(400, {
        code: "invalid",
        message: "The project and feature of a plan cannot be changed.",
      });
    }
    const next = await writeDraft(tx, planId, version, content);
    return {
      result: { version: next },
      event: {
        action: "draft.save",
        subjectId: planId,
        projectId: plan.projectId,
        planId,
        detail: { version: next },
      },
    };
  });
}

/** Puts the draft back to the newest revision. */
export function discardDraft(
  db: Database,
  actor: Actor,
  planId: string,
  version: number,
) {
  return change(db, actor, async (tx) => {
    const plan = await findPlan(tx, planId);
    const newest = await newestRevision(tx, planId);
    if (!newest) {
      throw conflict("There is no earlier revision to go back to.");
    }
    const next = await writeDraft(tx, planId, version, newest.content);
    return {
      result: { version: next },
      event: {
        action: "draft.discard",
        subjectId: planId,
        projectId: plan.projectId,
        planId,
        detail: { version: next, revision: newest.number },
      },
    };
  });
}

/** Turns the draft into a revision, which never changes again. */
export function submitDraft(
  db: Database,
  actor: Actor,
  planId: string,
  version: number,
) {
  return change(db, actor, async (tx) => {
    const plan = await findPlan(tx, planId);
    const draft = await lockDraft(tx, planId, version);
    const newest = await newestRevision(tx, planId);
    const hash = await contentHash(draft.content);
    if (newest?.contentHash === hash) {
      throw conflict(`Nothing has changed since revision ${newest.number}.`);
    }
    const revision = {
      id: crypto.randomUUID(),
      number: (newest?.number ?? 0) + 1,
    };
    await tx.insert(revisions).values({
      ...revision,
      planId,
      content: draft.content,
      contentHash: hash,
      authorKind: actor.kind,
      authorId: actor.id,
    });
    return {
      result: revision,
      event: {
        action: "revision.submit",
        subjectId: revision.id,
        projectId: plan.projectId,
        planId,
        detail: { number: revision.number, contentHash: hash },
      },
    };
  });
}

export async function getRevision(db: Database, id: string) {
  const [revision] = await db
    .select()
    .from(revisions)
    .where(eq(revisions.id, id));
  if (!revision) throw notFound("revision");
  return {
    id,
    planId: revision.planId,
    number: revision.number,
    contentHash: revision.contentHash,
    plan: revision.content,
  };
}

/** Records that a person approves a revision. Only the newest one counts. */
export function approveRevision(
  db: Database,
  actor: Actor,
  revisionId: string,
) {
  // auth.AGENT.2: checked here too, so no other way in can skip it.
  if (actor.kind !== "person") {
    throw forbidden("Only a person can approve a plan.");
  }
  return change(db, actor, async (tx) => {
    const revision = await getRevision(tx, revisionId);
    const plan = await findPlan(tx, revision.planId);
    // Waits for a submission that is under way, which locks the draft too.
    await tx
      .select({ id: drafts.id })
      .from(drafts)
      .where(eq(drafts.planId, plan.id))
      .for("update");
    const newest = await newestRevision(tx, plan.id);
    if (newest?.id !== revisionId) {
      throw conflict(
        `Revision ${revision.number} is no longer the newest one.`,
      );
    }
    const [approval] = await tx
      .insert(approvals)
      .values({ revisionId, approverId: actor.id })
      .onConflictDoNothing()
      .returning();
    if (!approval) throw conflict("You already approved this revision.");
    return {
      result: { id: approval.id },
      event: {
        action: "revision.approve",
        subjectId: revisionId,
        projectId: plan.projectId,
        planId: plan.id,
        detail: { number: revision.number, contentHash: revision.contentHash },
      },
    };
  });
}

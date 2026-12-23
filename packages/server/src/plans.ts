import {
  applyProposal,
  approvalMessage,
  contentHash,
  type Plan,
  type PlanFile,
  type PlanView,
  type Proposal,
  parsePlan,
  proposalErrors,
  type RevisionSummary,
  type RevisionView,
  verifyApproval,
} from "@planner/schema";
import { and, asc, desc, eq } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import { addThreads, listThreads } from "./comments.ts";
import type { Database } from "./database.ts";
import { conflict, forbidden, notFound, Problem } from "./problem.ts";
import { getProject } from "./projects.ts";
import type { Signer } from "./signing.ts";
import {
  approvals,
  drafts,
  people,
  plans,
  revisions,
  signingKeys,
  threads,
} from "./tables.ts";
import { isReserved } from "./trace/files.ts";

const OUTDATED =
  "This plan was changed somewhere else after you opened it. Nothing was overwritten.";

export async function findPlan(db: Database, id: string) {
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
async function lockDraft(tx: Database, planId: string, version?: number) {
  const [draft] = await tx
    .select()
    .from(drafts)
    .where(eq(drafts.planId, planId))
    .for("update");
  if (!draft) throw notFound("plan");
  if (version !== undefined && draft.version !== version) {
    throw conflict(OUTDATED);
  }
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
  if (isReserved(content.feature)) {
    throw conflict(
      `"${content.feature}" cannot be the name of a feature, because its file in the repository would clash with another. Choose a longer name.`,
    );
  }
  const [plan] = await tx
    .insert(plans)
    .values({ projectId, feature: content.feature })
    .onConflictDoNothing()
    .returning();
  if (plan) await tx.insert(drafts).values({ planId: plan.id, content });
  return plan;
}

/** Every approval of a plan whose signature fits what was approved. */
async function validApprovals(db: Database, planId: string) {
  const signed = await db
    .select({
      revisionId: approvals.revisionId,
      approverId: approvals.approverId,
      approver: people.name,
      approvedAt: approvals.approvedAt,
      signature: approvals.signature,
      publicKey: signingKeys.publicKey,
      plan: revisions.content,
      number: revisions.number,
      contentHash: revisions.contentHash,
    })
    .from(approvals)
    .innerJoin(people, eq(people.id, approvals.approverId))
    .innerJoin(
      signingKeys,
      and(
        eq(signingKeys.id, approvals.keyId),
        eq(signingKeys.personId, approvals.approverId),
      ),
    )
    .innerJoin(revisions, eq(revisions.id, approvals.revisionId))
    .where(eq(revisions.planId, planId))
    .orderBy(asc(approvals.approvedAt));
  // A row alone proves nothing. Only a signature that fits the plan counts.
  const valid = await Promise.all(
    signed.map((row) =>
      verifyApproval(
        row.plan,
        {
          project: row.plan.project,
          feature: row.plan.feature,
          contentHash: row.contentHash,
          approver: row.approverId,
          approvedAt: row.approvedAt.toISOString(),
        },
        row.signature,
        row.publicKey,
      ),
    ),
  );
  return signed.filter((_, index) => valid[index]);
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
  const approved = await validApprovals(db, planId);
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

// trace.EXPORT.1
/** The newest revision that is approved, with everything that proves it. */
export async function approvedRevision(db: Database, planId: string) {
  const all = await validApprovals(db, planId);
  const newest = Math.max(...all.map(({ number }) => number));
  const mine = all.filter(({ number }) => number === newest);
  const [first] = mine;
  if (!first) return null;
  return {
    revision: first.number,
    plan: first.plan,
    contentHash: first.contentHash,
    approvals: mine.map((row) => ({
      approver: row.approverId,
      approvedAt: row.approvedAt.toISOString(),
      signature: row.signature,
      publicKey: row.publicKey,
    })),
  };
}

/** The newest revision, and whether it counts as approved. */
export async function latest(db: Database, planId: string) {
  const [revision] = await listRevisions(db, planId);
  return { revision, approved: (revision?.approvals.length ?? 0) > 0 };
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

async function insertRevision(
  tx: Database,
  actor: Actor,
  values: {
    planId: string;
    number: number;
    content: Plan;
    contentHash: string;
  },
) {
  const id = crypto.randomUUID();
  await tx
    .insert(revisions)
    .values({ ...values, id, authorKind: actor.kind, authorId: actor.id });
  return { id, number: values.number };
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
    const revision = await insertRevision(tx, actor, {
      planId,
      number: (newest?.number ?? 0) + 1,
      content: draft.content,
      contentHash: hash,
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

const invalid = (errors: { path: string; message: string }[]) =>
  new Problem(400, {
    code: "invalid",
    message: "The plan was not saved. Fix every problem and send it again.",
    errors,
  });

// mcp.TOOLS.1
/**
 * Submits a full plan from an agent. It must be based on the newest revision,
 * and is refused while a person has edits that were not submitted.
 */
export function proposeRevision(
  db: Database,
  actor: Actor,
  planId: string,
  basedOn: number,
  proposal: Proposal,
) {
  return change(db, actor, async (tx) => {
    const { projectId } = await findPlan(tx, planId);
    const draft = await lockDraft(tx, planId);
    const newest = await newestRevision(tx, planId);
    const number = newest?.number ?? 0;
    if (number !== basedOn) {
      throw conflict(
        `Nothing was saved. The newest revision is ${number}, not ${basedOn}. Read it with get_plan, bring your changes into it and set basedOn to ${number}.`,
      );
    }
    const { nodes, links, steps, decisions, summary } = draft.content;
    const untouched = newest
      ? newest.contentHash === (await contentHash(draft.content))
      : draft.version === 1 &&
        summary === "" &&
        [nodes, links, steps, decisions].every((list) => list.length === 0);
    if (!untouched) {
      throw conflict(
        "Nothing was saved. A person has edits in this plan that were not submitted. Ask them to submit or discard those edits, and wait for their answer.",
      );
    }
    const errors = proposalErrors(draft.content, proposal);
    const { plan, retired } = applyProposal(draft.content, proposal);
    const parsed = parsePlan(plan);
    if (!parsed.ok) errors.push(...parsed.errors);
    if (errors.length > 0) throw invalid(errors);
    const hash = await contentHash(plan);
    if (newest?.contentHash === hash) {
      throw conflict(`Nothing has changed since revision ${number}.`);
    }
    await writeDraft(tx, planId, draft.version, plan);
    const revision = await insertRevision(tx, actor, {
      planId,
      number: number + 1,
      content: plan,
      contentHash: hash,
    });
    return {
      result: { revision: revision.number, retired },
      event: {
        action: "revision.propose",
        subjectId: revision.id,
        projectId,
        planId,
        detail: { number: revision.number, contentHash: hash },
      },
    };
  });
}

/** The newest revision of a plan, or its draft when none was submitted. */
export async function readPlan(db: Database, planId: string) {
  const { projectId, feature } = await findPlan(db, planId);
  const newest = await newestRevision(db, planId);
  const [draft] = await db
    .select()
    .from(drafts)
    .where(eq(drafts.planId, planId));
  if (!draft) throw notFound("plan");
  const { approved } = await latest(db, planId);
  return {
    projectId,
    feature,
    revision: newest?.number ?? 0,
    approved,
    unsubmittedEdits:
      newest !== undefined &&
      newest.contentHash !== (await contentHash(draft.content)),
    plan: newest?.content ?? draft.content,
  };
}

export async function getRevision(
  db: Database,
  id: string,
): Promise<RevisionView> {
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

// approve.SIGN.1
/** Signs a revision for a person. Only the newest one can be approved. */
export function approveRevision(
  db: Database,
  actor: Actor,
  signer: Signer,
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
    const approvedAt = new Date();
    const signature = signer.sign(
      approvalMessage({
        project: plan.projectId,
        feature: plan.feature,
        contentHash: revision.contentHash,
        approver: actor.id,
        approvedAt: approvedAt.toISOString(),
      }),
    );
    const [approval] = await tx
      .insert(approvals)
      .values({
        revisionId,
        approverId: actor.id,
        approvedAt,
        keyId: signer.keyId,
        signature,
      })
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

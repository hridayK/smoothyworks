import {
  type EditAnswer,
  PRODUCT_NAME,
  requestedChanges,
} from "@planner/schema";
import { and, desc, eq } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import { listThreads } from "./comments.ts";
import type { Database } from "./database.ts";
import { createPlan, latest } from "./plans.ts";
import { getProject } from "./projects.ts";
import { planOfFeature } from "./removal.ts";
import { plans, projects, work } from "./tables.ts";

type Place = { projectId: string; branch: string };

// mcp.TOOLS.1
/** Starts work on a feature. A feature that has a plan keeps that plan. */
export function startPlan(
  db: Database,
  actor: Actor,
  {
    projectId,
    branch,
    feature,
    title,
  }: Place & { feature: string; title: string },
): Promise<{ planId: string; created: boolean }> {
  return db.transaction(async (tx) => {
    await getProject(tx, projectId);
    const known = await planOfFeature(tx, projectId, feature);
    const planId =
      known?.id ??
      (await createPlan(tx, actor, projectId, { feature, title })).id;
    return change(tx, actor, async (inner) => {
      await inner.insert(work).values({
        projectId,
        branch,
        planId,
        actorKind: actor.kind,
        actorId: actor.id,
      });
      return {
        result: { planId, created: !known },
        event: {
          action: "work.start",
          subjectId: planId,
          projectId,
          planId,
          detail: { branch },
        },
      };
    });
  });
}

/** Records that a change is too small for a plan. It lasts for one commit. */
export function declarePatch(
  db: Database,
  actor: Actor,
  {
    projectId,
    branch,
    commit,
    reason,
  }: Place & { commit: string; reason: string },
) {
  return change(db, actor, async (tx) => {
    await getProject(tx, projectId);
    const id = crypto.randomUUID();
    await tx.insert(work).values({
      id,
      projectId,
      branch,
      commit,
      reason,
      actorKind: actor.kind,
      actorId: actor.id,
    });
    return {
      result: { id },
      event: {
        action: "work.patch",
        subjectId: id,
        projectId,
        detail: { branch, commit, reason },
      },
    };
  });
}

// agent.HOOK.1
/**
 * Says whether code may be edited on a branch. The newest plan or patch there
 * counts. A patch from before the last commit is over, so the one before it
 * counts again.
 */
export async function mayEdit(
  db: Database,
  { projectId, branch }: Place,
  commit: string,
): Promise<EditAnswer> {
  const no = (reason: string) => ({ allowed: false, reason });
  const [project] = await db
    .select({ deletedAt: projects.deletedAt })
    .from(projects)
    .where(eq(projects.id, projectId));
  if (project?.deletedAt) {
    return no(
      `The project of this repository was deleted in ${PRODUCT_NAME}. Stop and tell the person. They can bring it back by running "${PRODUCT_NAME} init" here, or stop using ${PRODUCT_NAME} by removing its hook from .claude/settings.local.json.`,
    );
  }
  const rows = await db
    .select({
      planId: work.planId,
      commit: work.commit,
      reason: work.reason,
      feature: plans.feature,
      archivedAt: plans.archivedAt,
      deletedAt: plans.deletedAt,
    })
    .from(work)
    .leftJoin(plans, eq(plans.id, work.planId))
    .where(and(eq(work.projectId, projectId), eq(work.branch, branch)))
    .orderBy(desc(work.position));
  const current = rows.find((row) => row.planId || row.commit === commit);
  // plan.REMOVE.1: a plan that was put away allows nothing.
  if (!current || current.archivedAt || current.deletedAt) {
    return no(
      `There is no approved plan for the branch "${branch}". Use the visual-plan skill: call start_plan and propose_revision, share the link and stop until a person approves. If the change is a small patch, call declare_patch with the reason instead.`,
    );
  }
  if (!current.planId) {
    return { allowed: true, reason: `Small patch: ${current.reason}` };
  }
  const { revision, approved } = await latest(db, current.planId);
  const plan = `The plan "${current.feature}" (${current.planId})`;
  if (approved) {
    return {
      allowed: true,
      reason: `${plan} is approved at revision ${revision?.number}.`,
    };
  }
  const request =
    revision &&
    requestedChanges(await listThreads(db, current.planId), revision.id);
  if (request) {
    return no(
      `The person asked for changes to revision ${revision.number} of ${plan}. Read them with list_comments, send a new revision, answer with reply_comment, share the link and stop.`,
    );
  }
  return no(
    revision
      ? `${plan} is waiting for a person to approve revision ${revision.number}. Share its link, ask for a review and stop. Read the feedback with list_comments when they answer.`
      : `${plan} has no submitted revision yet. Call propose_revision, share the link and stop until a person approves.`,
  );
}

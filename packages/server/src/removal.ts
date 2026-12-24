import { and, eq, isNull } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { conflict, forbidden, notFound } from "./problem.ts";
import { getProject } from "./projects.ts";
import {
  approvals,
  drafts,
  plans,
  projects,
  revisions,
  threads,
} from "./tables.ts";

const archived = (feature: string) =>
  conflict(
    `The plan "${feature}" is archived. A person can restore it on the start page.`,
  );

/** Finds a plan that can be used, so not a deleted or an archived one. */
export async function findPlan(db: Database, id: string) {
  const plan = await findStored(db, id);
  if (plan.archivedAt) throw archived(plan.feature);
  return plan;
}

async function findStored(db: Database, id: string) {
  const [plan] = await db
    .select()
    .from(plans)
    .where(and(eq(plans.id, id), isNull(plans.deletedAt)));
  if (!plan) throw notFound("plan");
  await getProject(db, plan.projectId); // Refuses a deleted project.
  return plan;
}

/** The plan of a feature, if it has one. An archived one keeps its name. */
export async function planOfFeature(
  db: Database,
  projectId: string,
  feature: string,
) {
  const [plan] = await db
    .select()
    .from(plans)
    .where(
      and(
        eq(plans.projectId, projectId),
        eq(plans.feature, feature),
        isNull(plans.deletedAt),
      ),
    );
  if (plan?.archivedAt) throw archived(feature);
  return plan;
}

// plan.REMOVE.1
/**
 * Deletes a plan that was never approved: its draft and comments. Submitted
 * revisions are add-only, so they stay in the records but are not shown.
 */
export function deletePlan(db: Database, actor: Actor, planId: string) {
  // auth.AGENT.2: checked here too, so no other way in can skip it.
  if (actor.kind !== "person") {
    throw forbidden("Only a person can delete a plan.");
  }
  return change(db, actor, async (tx) => {
    const { projectId, feature } = await findStored(tx, planId);
    // Waits for an approval that is under way, which locks the draft too.
    const [draft] = await tx
      .select()
      .from(drafts)
      .where(eq(drafts.planId, planId))
      .for("update");
    if (!draft) throw notFound("plan");
    const [approval] = await tx
      .select({ id: approvals.id })
      .from(approvals)
      .innerJoin(revisions, eq(revisions.id, approvals.revisionId))
      .where(eq(revisions.planId, planId))
      .limit(1);
    if (approval) {
      throw conflict("This plan was approved before. Archive it instead.");
    }
    await tx.delete(threads).where(eq(threads.planId, planId));
    await tx.delete(drafts).where(eq(drafts.planId, planId));
    await tx
      .update(plans)
      .set({ deletedAt: new Date() })
      .where(eq(plans.id, planId));
    return {
      result: { id: planId },
      event: {
        action: "plan.delete",
        subjectId: planId,
        projectId,
        planId,
        detail: { feature, title: draft.content.title },
      },
    };
  });
}

// project.REMOVE.1
/** Hides a project and everything in it. Every record is kept. */
export function deleteProject(db: Database, actor: Actor, id: string) {
  if (actor.kind !== "person") {
    throw forbidden("Only a person can delete a project.");
  }
  return change(db, actor, async (tx) => {
    const { name } = await getProject(tx, id);
    await tx
      .update(projects)
      .set({ deletedAt: new Date() })
      .where(eq(projects.id, id));
    return {
      result: { id },
      event: {
        action: "project.delete",
        subjectId: id,
        projectId: id,
        detail: { name },
      },
    };
  });
}

/** Puts a plan away with everything in it, or brings it back. */
export function archivePlan(
  db: Database,
  actor: Actor,
  planId: string,
  archive: boolean,
) {
  if (actor.kind !== "person") {
    throw forbidden("Only a person can archive a plan.");
  }
  return change(db, actor, async (tx) => {
    const { projectId, feature } = await findStored(tx, planId);
    await tx
      .update(plans)
      .set({ archivedAt: archive ? new Date() : null })
      .where(eq(plans.id, planId));
    return {
      result: { id: planId, archived: archive },
      event: {
        action: archive ? "plan.archive" : "plan.restore",
        subjectId: planId,
        projectId,
        planId,
        detail: { feature },
      },
    };
  });
}

import { requestedChanges, type Target, type Thread } from "@planner/schema";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { conflict, notFound } from "./problem.ts";
import { findPlan } from "./removal.ts";
import {
  agentTokens,
  approvals,
  comments,
  people,
  revisions,
  threads,
} from "./tables.ts";

export async function listThreads(
  db: Database,
  planId: string,
): Promise<Thread[]> {
  const rows = await db
    .select({
      id: comments.id,
      text: comments.text,
      createdAt: comments.createdAt,
      importedAuthor: comments.importedAuthor,
      authorName: people.name,
      agentName: agentTokens.name,
      thread: threads,
    })
    .from(threads)
    .innerJoin(comments, eq(comments.threadId, threads.id))
    .leftJoin(people, eq(people.id, comments.authorId))
    .leftJoin(agentTokens, eq(agentTokens.id, comments.authorId))
    .where(eq(threads.planId, planId))
    .orderBy(asc(threads.position), asc(comments.position));
  const byId = new Map<string, Thread>();
  for (const { thread, ...comment } of rows) {
    const found = byId.get(thread.id) ?? {
      id: thread.id,
      target: { kind: thread.targetKind, id: thread.targetId },
      resolved: thread.resolved,
      comments: [],
    };
    found.comments.push({
      id: comment.id,
      author:
        comment.importedAuthor ??
        comment.authorName ??
        comment.agentName ??
        "Unknown",
      createdAt: comment.createdAt.toISOString(),
      text: comment.text,
    });
    byId.set(thread.id, found);
  }
  return [...byId.values()];
}

/** Saves threads from a file. An ID is kept unless it is already in use. */
export async function addThreads(
  tx: Database,
  actor: Actor,
  planId: string,
  imported: Thread[],
) {
  const isId = (id: string) => z.uuid().safeParse(id).success;
  const threadIds = imported.map((thread) => thread.id).filter(isId);
  const commentIds = imported
    .flatMap((thread) => thread.comments.map((comment) => comment.id))
    .filter(isId);
  const used = new Set(
    [
      ...(await tx
        .select({ id: threads.id })
        .from(threads)
        .where(inArray(threads.id, threadIds))),
      ...(await tx
        .select({ id: comments.id })
        .from(comments)
        .where(inArray(comments.id, commentIds))),
    ].map((row) => row.id),
  );
  const keep = (id: string) => {
    const free = isId(id) && !used.has(id);
    used.add(id);
    return free ? id : crypto.randomUUID();
  };
  for (const thread of imported) {
    const threadId = keep(thread.id);
    await tx.insert(threads).values({
      id: threadId,
      planId,
      targetKind: thread.target.kind,
      targetId: thread.target.id,
      resolved: thread.resolved,
    });
    await tx.insert(comments).values(
      thread.comments.map((comment) => ({
        id: keep(comment.id),
        threadId,
        text: comment.text,
        authorKind: actor.kind,
        authorId: actor.id,
        importedAuthor: comment.author,
        createdAt: new Date(comment.createdAt),
      })),
    );
  }
}

async function findThread(db: Database, id: string) {
  const [thread] = await db.select().from(threads).where(eq(threads.id, id));
  if (!thread) throw notFound("comment thread");
  const { projectId } = await findPlan(db, thread.planId);
  return { thread, projectId };
}

// approve.REQUEST.1
/** Changes can only be asked for while the newest revision is not approved. */
async function checkRequest(tx: Database, planId: string, revisionId: string) {
  const [newest] = await tx
    .select({ id: revisions.id, approval: approvals.id })
    .from(revisions)
    .leftJoin(approvals, eq(approvals.revisionId, revisions.id))
    .where(eq(revisions.planId, planId))
    .orderBy(desc(revisions.number))
    .limit(1);
  if (newest?.id !== revisionId) {
    throw conflict("There is a newer revision. Look at that one first.");
  }
  if (newest.approval) {
    throw conflict("This revision is already approved.");
  }
  if (requestedChanges(await listThreads(tx, planId), revisionId)) {
    throw conflict("Changes to this revision were already requested.");
  }
}

export function startThread(
  db: Database,
  actor: Actor,
  planId: string,
  target: Target,
  text: string,
) {
  return change(db, actor, async (tx) => {
    const plan = await findPlan(tx, planId);
    if (target.kind === "revision") await checkRequest(tx, planId, target.id);
    const id = crypto.randomUUID();
    await tx.insert(threads).values({
      id,
      planId,
      targetKind: target.kind,
      targetId: target.id,
    });
    await tx.insert(comments).values({
      threadId: id,
      text,
      authorKind: actor.kind,
      authorId: actor.id,
    });
    return {
      result: { id },
      event: {
        action: "comment.start",
        subjectId: id,
        projectId: plan.projectId,
        planId,
        detail: { target },
      },
    };
  });
}

export function replyToThread(
  db: Database,
  actor: Actor,
  threadId: string,
  text: string,
) {
  return change(db, actor, async (tx) => {
    const { thread, projectId } = await findThread(tx, threadId);
    const id = crypto.randomUUID();
    await tx.insert(comments).values({
      id,
      threadId,
      text,
      authorKind: actor.kind,
      authorId: actor.id,
    });
    return {
      result: { id },
      event: {
        action: "comment.reply",
        subjectId: id,
        projectId,
        planId: thread.planId,
        detail: { thread: threadId },
      },
    };
  });
}

export function resolveThread(
  db: Database,
  actor: Actor,
  threadId: string,
  resolved: boolean,
) {
  return change(db, actor, async (tx) => {
    const { thread, projectId } = await findThread(tx, threadId);
    await tx.update(threads).set({ resolved }).where(eq(threads.id, threadId));
    return {
      result: { id: threadId, resolved },
      event: {
        action: resolved ? "comment.resolve" : "comment.reopen",
        subjectId: threadId,
        projectId,
        planId: thread.planId,
      },
    };
  });
}

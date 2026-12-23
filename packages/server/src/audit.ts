import type { AuditEvent } from "@planner/schema";
import { desc, eq } from "drizzle-orm";
import type { Database } from "./database.ts";
import { auditEvents } from "./tables.ts";

/** Who is making a change. */
export type Actor = { kind: "person" | "agent"; id: string };

type Event = {
  action: string;
  subjectId: string;
  projectId?: string;
  planId?: string;
  detail?: Record<string, unknown>;
};

// server.STORE.3
/**
 * Makes a change and records it. Both are saved together or not at all, and
 * a change cannot be made without saying what to record.
 */
export async function change<T>(
  db: Database,
  actor: Actor,
  work: (tx: Database) => Promise<{ result: T; event: Event }>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const { result, event } = await work(tx);
    await tx.insert(auditEvents).values({
      detail: {},
      ...event,
      actorKind: actor.kind,
      actorId: actor.id,
    });
    return result;
  });
}

/** What happened in a project, newest first. */
export async function listEvents(
  db: Database,
  projectId: string,
): Promise<AuditEvent[]> {
  const rows = await db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.projectId, projectId))
    .orderBy(desc(auditEvents.position))
    .limit(500);
  return rows.map(toEvent);
}

export function toEvent(row: typeof auditEvents.$inferSelect): AuditEvent {
  return {
    id: row.id,
    actor: { kind: row.actorKind, id: row.actorId },
    action: row.action,
    planId: row.planId,
    subjectId: row.subjectId,
    detail: row.detail,
    createdAt: row.createdAt.toISOString(),
  };
}

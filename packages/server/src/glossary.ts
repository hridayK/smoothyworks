import type { AuditEvent, GlossaryTerm, NewTerm } from "@planner/schema";
import { nameKey } from "@planner/schema";
import { asc, desc, eq, sql } from "drizzle-orm";
import { type Actor, change, toEvent } from "./audit.ts";
import type { Database } from "./database.ts";
import { conflict, notFound } from "./problem.ts";
import { getProject } from "./projects.ts";
import { auditEvents, glossaryNames, glossaryTerms } from "./tables.ts";

const shape = {
  id: glossaryTerms.id,
  term: glossaryTerms.term,
  meaning: glossaryTerms.meaning,
  otherNames: glossaryTerms.otherNames,
  version: glossaryTerms.version,
};

export async function listTerms(
  db: Database,
  projectId: string,
): Promise<GlossaryTerm[]> {
  await getProject(db, projectId);
  return db
    .select(shape)
    .from(glossaryTerms)
    .where(eq(glossaryTerms.projectId, projectId))
    .orderBy(asc(sql`lower(${glossaryTerms.term})`));
}

/** Locks a term and checks that the caller has seen its newest version. */
async function lockTerm(tx: Database, id: string, version: number) {
  const [found] = await tx
    .select()
    .from(glossaryTerms)
    .where(eq(glossaryTerms.id, id))
    .for("update");
  if (!found) throw notFound("term");
  if (found.version !== version) {
    throw conflict(
      `"${found.term}" was changed somewhere else after you opened it. Nothing was overwritten.`,
    );
  }
  return found;
}

/** Reserves the names of a term. Fails if another term has one of them. */
async function saveNames(
  tx: Database,
  projectId: string,
  termId: string,
  { term, otherNames }: NewTerm,
) {
  await tx.delete(glossaryNames).where(eq(glossaryNames.termId, termId));
  for (const name of [term, ...otherNames]) {
    const [saved] = await tx
      .insert(glossaryNames)
      .values({ projectId, termId, name: nameKey(name) })
      .onConflictDoNothing()
      .returning();
    if (!saved) throw conflict(`"${name}" is already in the glossary.`);
  }
}

const said = ({ term, meaning, otherNames }: NewTerm): NewTerm => ({
  term,
  meaning,
  otherNames,
});

// glossary.TERM.1
export function addTerm(
  db: Database,
  actor: Actor,
  projectId: string,
  entry: NewTerm,
) {
  return change(db, actor, async (tx) => {
    await getProject(tx, projectId);
    const id = crypto.randomUUID();
    await tx.insert(glossaryTerms).values({ id, projectId, ...entry });
    await saveNames(tx, projectId, id, entry);
    return {
      result: { id },
      event: {
        action: "glossary.add",
        subjectId: id,
        projectId,
        detail: { to: said(entry) },
      },
    };
  });
}

export function updateTerm(
  db: Database,
  actor: Actor,
  id: string,
  version: number,
  entry: NewTerm,
) {
  return change(db, actor, async (tx) => {
    const before = await lockTerm(tx, id, version);
    await saveNames(tx, before.projectId, id, entry);
    await tx
      .update(glossaryTerms)
      .set({ ...entry, version: version + 1 })
      .where(eq(glossaryTerms.id, id));
    return {
      result: { version: version + 1 },
      event: {
        action: "glossary.edit",
        subjectId: id,
        projectId: before.projectId,
        detail: { from: said(before), to: said(entry) },
      },
    };
  });
}

export function deleteTerm(
  db: Database,
  actor: Actor,
  id: string,
  version: number,
) {
  return change(db, actor, async (tx) => {
    const before = await lockTerm(tx, id, version);
    await tx.delete(glossaryTerms).where(eq(glossaryTerms.id, id));
    return {
      result: { id },
      event: {
        action: "glossary.delete",
        subjectId: id,
        projectId: before.projectId,
        detail: { from: said(before) },
      },
    };
  });
}

/** Every change to a term, newest first, with what it said before. */
export async function termHistory(
  db: Database,
  id: string,
): Promise<AuditEvent[]> {
  const rows = await db
    .select()
    .from(auditEvents)
    .where(eq(auditEvents.subjectId, id))
    .orderBy(desc(auditEvents.position));
  if (!rows[0]?.action.startsWith("glossary.")) throw notFound("term");
  return rows.map(toEvent);
}

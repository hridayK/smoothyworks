import type { Person, ProjectSummary } from "@planner/schema";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { conflict, notFound } from "./problem.ts";
import {
  approvals,
  drafts,
  people,
  plans,
  projects,
  repositories,
  revisions,
} from "./tables.ts";

/** The person using this computer. Created the first time. */
export async function localPerson(db: Database): Promise<Person> {
  const [found] = await db
    .select({ id: people.id, name: people.name })
    .from(people)
    .orderBy(asc(people.createdAt))
    .limit(1);
  if (found) return found;
  const person = { id: crypto.randomUUID(), name: "You" };
  return change(db, { kind: "person", id: person.id }, async (tx) => {
    await tx.insert(people).values(person);
    return {
      result: person,
      event: { action: "person.create", subjectId: person.id },
    };
  });
}

export async function getPerson(db: Database, id: string): Promise<Person> {
  const [person] = await db
    .select({ id: people.id, name: people.name })
    .from(people)
    .where(eq(people.id, id));
  if (!person) throw notFound("person");
  return person;
}

export function renamePerson(db: Database, actor: Actor, name: string) {
  return change(db, actor, async (tx) => {
    const before = await getPerson(tx, actor.id);
    await tx.update(people).set({ name }).where(eq(people.id, actor.id));
    return {
      result: { ...before, name },
      event: {
        action: "person.rename",
        subjectId: actor.id,
        detail: { from: before.name, to: name },
      },
    };
  });
}

export async function getProject(db: Database, id: string) {
  const [project] = await db
    .select({ id: projects.id, name: projects.name })
    .from(projects)
    .where(and(eq(projects.id, id), isNull(projects.deletedAt)));
  if (!project) throw notFound("project");
  return project;
}

export async function listProjects(db: Database): Promise<ProjectSummary[]> {
  const all = await db
    .select({
      id: projects.id,
      name: projects.name,
      connected: sql<boolean>`${repositories.projectId} is not null`,
    })
    .from(projects)
    .leftJoin(repositories, eq(repositories.projectId, projects.id))
    .where(isNull(projects.deletedAt))
    .orderBy(asc(projects.createdAt));
  const rows = await db
    .select({
      id: plans.id,
      projectId: plans.projectId,
      feature: plans.feature,
      title: sql<string>`${drafts.content} ->> 'title'`,
      revision: sql<
        number | null
      >`(select max(${revisions.number}) from ${revisions} where ${revisions.planId} = ${plans.id})`,
      approved: sql<boolean>`exists (select 1 from ${approvals} join ${revisions} on ${revisions.id} = ${approvals.revisionId} where ${revisions.planId} = ${plans.id})`,
      archived: sql<boolean>`${plans.archivedAt} is not null`,
    })
    .from(plans)
    .innerJoin(drafts, eq(drafts.planId, plans.id))
    .orderBy(asc(plans.createdAt));
  return all.map((project) => ({
    ...project,
    plans: rows
      .filter((plan) => plan.projectId === project.id)
      .map(({ projectId: _, ...plan }) => plan),
  }));
}

/** Makes a project, or brings back a deleted one that has this ID. */
export function createProject(
  db: Database,
  actor: Actor,
  name: string,
  id: string = crypto.randomUUID(),
) {
  return change(db, actor, async (tx) => {
    const project = { id, name };
    const [made] = await tx
      .insert(projects)
      .values(project)
      .onConflictDoNothing()
      .returning();
    if (!made) {
      const [restored] = await tx
        .update(projects)
        .set({ deletedAt: null })
        .where(and(eq(projects.id, id), isNotNull(projects.deletedAt)))
        .returning({ id: projects.id, name: projects.name });
      if (!restored) throw conflict("This project already exists.");
      return {
        result: restored,
        event: {
          action: "project.restore",
          subjectId: id,
          projectId: id,
          detail: { name: restored.name },
        },
      };
    }
    return {
      result: project,
      event: {
        action: "project.create",
        subjectId: project.id,
        projectId: project.id,
        detail: { name },
      },
    };
  });
}

export function renameProject(
  db: Database,
  actor: Actor,
  id: string,
  name: string,
) {
  return change(db, actor, async (tx) => {
    const before = await getProject(tx, id);
    await tx.update(projects).set({ name }).where(eq(projects.id, id));
    return {
      result: { id, name },
      event: {
        action: "project.rename",
        subjectId: id,
        projectId: id,
        detail: { from: before.name, to: name },
      },
    };
  });
}

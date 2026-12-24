import type { Plan } from "@planner/schema";
import { sql } from "drizzle-orm";
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  json,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

// server.STORE.1
// Every record has a UUID, so data from several machines can be combined later.
// Names are only labels. Nothing refers to a project or person by name.

const id = () => uuid().primaryKey().defaultRandom();
const createdAt = () =>
  timestamp({ withTimezone: true }).notNull().defaultNow();
const actorKind = () => text({ enum: ["person", "agent"] }).notNull();

export const projects = pgTable("projects", {
  id: id(),
  name: text().notNull(),
  createdAt: createdAt(),
  // project.REMOVE.1
  deletedAt: timestamp({ withTimezone: true }),
});

// trace.EXPORT.1
/** Where the repository of a project is. True on this computer only. */
export const repositories = pgTable("repositories", {
  projectId: uuid()
    .primaryKey()
    .references(() => projects.id),
  folder: text().notNull(),
});

export const people = pgTable("people", {
  id: id(),
  name: text().notNull(),
  createdAt: createdAt(),
});

export const plans = pgTable(
  "plans",
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    feature: text().notNull(),
    createdAt: createdAt(),
    // plan.REMOVE.1
    archivedAt: timestamp({ withTimezone: true }),
    /** Set when only the add-only records of the plan are left. */
    deletedAt: timestamp({ withTimezone: true }),
  },
  // A deleted plan does not keep its name from being used again.
  (table) => [
    uniqueIndex()
      .on(table.projectId, table.feature)
      .where(sql`${table.deletedAt} IS NULL`),
  ],
);

/** The working copy of a plan. Its version goes up with every save. */
export const drafts = pgTable("drafts", {
  id: id(),
  planId: uuid()
    .notNull()
    .unique()
    .references(() => plans.id),
  version: integer().notNull().default(1),
  content: json().$type<Plan>().notNull(),
  updatedAt: createdAt(),
});

/** A submitted plan. Rows are never changed or deleted. */
export const revisions = pgTable(
  "revisions",
  {
    id: id(),
    planId: uuid()
      .notNull()
      .references(() => plans.id),
    number: integer().notNull(),
    content: json().$type<Plan>().notNull(),
    contentHash: text().notNull(),
    authorKind: actorKind(),
    authorId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (table) => [unique().on(table.planId, table.number)],
);

export const threads = pgTable(
  "threads",
  {
    id: id(),
    planId: uuid()
      .notNull()
      .references(() => plans.id),
    targetKind: text({
      enum: ["node", "link", "step", "revision"],
    }).notNull(),
    targetId: text().notNull(),
    resolved: boolean().notNull().default(false),
    position: bigserial({ mode: "number" }).notNull(),
  },
  (table) => [index().on(table.planId)],
);

export const comments = pgTable(
  "comments",
  {
    id: id(),
    threadId: uuid()
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    text: text().notNull(),
    authorKind: actorKind(),
    authorId: uuid().notNull(),
    /** Set when the comment came from a file, whose author is not known here. */
    importedAuthor: text(),
    createdAt: createdAt(),
    position: bigserial({ mode: "number" }).notNull(),
  },
  (table) => [index().on(table.threadId)],
);

// approve.SIGN.1
/** Public keys only. They are kept for good, to check old approvals. */
export const signingKeys = pgTable("signing_keys", {
  id: id(),
  personId: uuid()
    .notNull()
    .references(() => people.id),
  publicKey: text().notNull(),
  createdAt: createdAt(),
});

export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    revisionId: uuid()
      .notNull()
      .references(() => revisions.id),
    approverId: uuid()
      .notNull()
      .references(() => people.id),
    approvedAt: createdAt(),
    keyId: uuid()
      .notNull()
      .references(() => signingKeys.id),
    signature: text().notNull(),
  },
  (table) => [unique().on(table.revisionId, table.approverId)],
);

/** Who changed what, and when. Rows are never changed or deleted. */
export const auditEvents = pgTable(
  "audit_events",
  {
    id: id(),
    position: bigserial({ mode: "number" }).notNull(),
    projectId: uuid().references(() => projects.id),
    planId: uuid().references(() => plans.id),
    actorKind: actorKind(),
    actorId: uuid().notNull(),
    action: text().notNull(),
    subjectId: uuid().notNull(),
    detail: json().$type<Record<string, unknown>>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index().on(table.projectId, table.position)],
);

// mcp.TOOLS.1
/**
 * What is being worked on in each branch: a plan, or a patch too small for
 * one. A patch counts only while the branch is still at its commit.
 */
export const work = pgTable(
  "work",
  {
    id: id(),
    position: bigserial({ mode: "number" }).notNull(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    branch: text().notNull(),
    planId: uuid().references(() => plans.id),
    commit: text(),
    reason: text(),
    actorKind: actorKind(),
    actorId: uuid().notNull(),
    createdAt: createdAt(),
  },
  (table) => [
    index().on(table.projectId, table.branch, table.position),
    check(
      "work_plan_or_patch",
      sql`(${table.planId} IS NULL) = (${table.commit} IS NOT NULL AND ${table.reason} IS NOT NULL)`,
    ),
  ],
);

// glossary.TERM.1
/** What the words of a project mean. */
export const glossaryTerms = pgTable(
  "glossary_terms",
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    term: text().notNull(),
    meaning: text().notNull(),
    otherNames: json().$type<string[]>().notNull(),
    version: integer().notNull().default(1),
    createdAt: createdAt(),
  },
  (table) => [index().on(table.projectId)],
);

/** Every name in lowercase, so the database refuses to explain one twice. */
export const glossaryNames = pgTable(
  "glossary_names",
  {
    projectId: uuid().notNull(),
    name: text().notNull(),
    termId: uuid()
      .notNull()
      .references(() => glossaryTerms.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.name] })],
);

// auth.PERSON.1
/** Signed-in browsers. Only a hash is kept, so the data cannot sign in. */
export const sessions = pgTable("sessions", {
  id: id(),
  personId: uuid()
    .notNull()
    .references(() => people.id),
  tokenHash: text().notNull().unique(),
  createdAt: createdAt(),
  expiresAt: timestamp({ withTimezone: true }).notNull(),
});

// glossary.AGENT.1
/** Terms from agents. A row leaves when a person accepts or dismisses it. */
export const glossarySuggestions = pgTable(
  "glossary_suggestions",
  {
    id: id(),
    projectId: uuid()
      .notNull()
      .references(() => projects.id),
    agentId: uuid()
      .notNull()
      .references(() => agentTokens.id),
    term: text().notNull(),
    meaning: text().notNull(),
    otherNames: json().$type<string[]>().notNull(),
    createdAt: createdAt(),
  },
  (table) => [index().on(table.projectId)],
);

// auth.AGENT.1
export const agentTokens = pgTable("agent_tokens", {
  id: id(),
  name: text().notNull(),
  createdBy: uuid()
    .notNull()
    .references(() => people.id),
  tokenHash: text().notNull().unique(),
  createdAt: createdAt(),
  revokedAt: timestamp({ withTimezone: true }),
});

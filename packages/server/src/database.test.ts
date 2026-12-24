import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, test } from "vitest";
import { type Database, migrationsFolder, openDatabase } from "./database.ts";
import { dataFolder } from "./dataFolder.ts";
import { people, projects } from "./tables.ts";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "planner-test-"));
});
afterAll(() => rm(folder, { recursive: true, force: true }));

async function use<T>(
  name: string,
  work: (db: Database) => Promise<T>,
  migrations?: string,
): Promise<T> {
  const { db, close } = await openDatabase(join(folder, name), migrations);
  try {
    return await work(db);
  } finally {
    await close();
  }
}

test("server.STORE.1: data survives a restart, and renaming changes no ID", async () => {
  const before = await use("restart", async (db) => {
    const [project] = await db
      .insert(projects)
      .values({ name: "Old name" })
      .returning();
    const [person] = await db
      .insert(people)
      .values({ name: "Old person" })
      .returning();
    await db.update(projects).set({ name: "New name" });
    await db.update(people).set({ name: "New person" });
    return { project, person };
  });
  const after = await use("restart", async (db) => ({
    project: (await db.select().from(projects))[0],
    person: (await db.select().from(people))[0],
  }));
  expect(after.project).toEqual({ ...before.project, name: "New name" });
  expect(after.person).toEqual({ ...before.person, name: "New person" });
});

test("server.STORE.1: a database from the first version is brought up to date", async () => {
  const old = join(folder, "old-migrations");
  await cp(migrationsFolder, old, { recursive: true });
  const journalFile = join(old, "meta", "_journal.json");
  const journal = JSON.parse(await readFile(journalFile, "utf8"));
  journal.entries = journal.entries.slice(0, 1);
  await writeFile(journalFile, JSON.stringify(journal));

  const id = await use(
    "upgrade",
    async (db) => {
      // Written as SQL, because the tables did not have every column yet.
      const id = crypto.randomUUID();
      await db.execute(
        sql`INSERT INTO projects (id, name) VALUES (${id}, 'Kept')`,
      );
      // An approval from before they were signed must not stop the update.
      await db.execute(sql`INSERT INTO people (name) VALUES ('P')`);
      await db.execute(sql`
        INSERT INTO plans (project_id, feature) SELECT id, 'f' FROM projects`);
      await db.execute(sql`
        INSERT INTO revisions
          (plan_id, number, content, content_hash, author_kind, author_id)
        SELECT id, 1, '{}', 'h', 'person', gen_random_uuid() FROM plans`);
      await db.execute(sql`
        INSERT INTO approvals (revision_id, approver_id)
        SELECT revisions.id, people.id FROM revisions, people`);
      return id;
    },
    old,
  );
  const kept = await use("upgrade", (db) =>
    db.select().from(projects).where(eq(projects.id, id)),
  );
  expect(kept[0]?.name).toBe("Kept");
});

test("server.STORE.1: data is kept in the app data folder of each system", () => {
  const windows = dataFolder({ LOCALAPPDATA: "X" }, "win32");
  expect(windows).toBe(join("X", "planner"));
  expect(dataFolder({}, "darwin")).toContain("Application Support");
  expect(dataFolder({ XDG_DATA_HOME: "Y" }, "linux")).toBe(
    join("Y", "planner"),
  );
  expect(dataFolder({ PLANNER_DATA_DIR: "Z" }, "win32")).toBe("Z");
});

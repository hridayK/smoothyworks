import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import { openDatabase } from "./database.ts";

test("server.STORE.2: revisions and audit events cannot be changed or removed", async () => {
  const { db, close } = await openDatabase("memory");
  await db.execute(sql`
    INSERT INTO audit_events (actor_kind, actor_id, action, subject_id, detail)
    VALUES ('person', gen_random_uuid(), 'test', gen_random_uuid(), '{}')`);
  await db.execute(sql`INSERT INTO projects (name) VALUES ('P')`);
  await db.execute(sql`
    INSERT INTO plans (project_id, feature) SELECT id, 'f' FROM projects`);
  await db.execute(sql`
    INSERT INTO revisions
      (plan_id, number, content, content_hash, author_kind, author_id)
    SELECT id, 1, '{}', 'h', 'person', gen_random_uuid() FROM plans`);
  for (const table of ["revisions", "audit_events"]) {
    const name = sql.identifier(table);
    for (const change of [
      sql`UPDATE ${name} SET created_at = now()`,
      sql`DELETE FROM ${name}`,
      sql`TRUNCATE ${name} CASCADE`,
    ]) {
      const error = await db.execute(change).then(
        () => null,
        (reason: Error) => reason,
      );
      expect(String(error?.cause)).toContain(`${table} is add-only`);
    }
    const left = await db.execute(sql`SELECT * FROM ${name}`);
    expect((left as unknown as { rows: unknown[] }).rows).toHaveLength(1);
  }
  await close();
});

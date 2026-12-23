import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

/** Any Postgres that Drizzle can use, so a team server can bring its own. */
export type Database = PgDatabase<PgQueryResultHKT>;

export const migrationsFolder = fileURLToPath(
  new URL("../migrations", import.meta.url),
);

/** Whether a data folder has a database in it. */
export const hasData = (folder: string) => existsSync(join(folder, "database"));

// server.STORE.1
/** Opens the database in a folder and brings its tables up to date. */
export async function openDatabase(
  folder: string | "memory",
  migrations = migrationsFolder,
) {
  let place = "memory://";
  if (folder !== "memory") {
    await mkdir(folder, { recursive: true });
    place = join(folder, "database");
  }
  const client = await PGlite.create(place);
  const db = drizzle(client, { casing: "snake_case" });
  try {
    await migrate(db, { migrationsFolder: migrations });
  } catch (error) {
    await client.close();
    throw error;
  }
  return { db: db as Database, close: () => client.close() };
}

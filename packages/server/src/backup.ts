import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { is, sql } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { z } from "zod";
import {
  type Database,
  hasData,
  migrationsFolder,
  openDatabase,
} from "./database.ts";
import { claim } from "./lock.ts";
import { KEY_FILE, saveKey } from "./signing.ts";
import * as schema from "./tables.ts";

const FORMAT = "planner-backup";

export { KEY_FILE, saveKey } from "./signing.ts";

const backupSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(1),
  /** How many migrations the database had, so older records can be loaded. */
  migrations: z.int().positive(),
  createdAt: z.iso.datetime(),
  /** Every record, as Postgres writes it, by table. */
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  /** The private key, only when it was asked for. */
  signingKey: z.string().optional(),
});
export type Backup = z.infer<typeof backupSchema>;

/** Every table, with the ones that others refer to first. */
function tablesInOrder(): string[] {
  const all = Object.values(schema)
    .filter((value) => is(value, PgTable))
    .map((table) => getTableConfig(table));
  const order: string[] = [];
  const add = (name: string) => {
    if (order.includes(name)) return;
    const table = all.find((other) => other.name === name);
    for (const key of table?.foreignKeys ?? []) {
      add(getTableConfig(key.reference().foreignTable).name);
    }
    order.push(name);
  };
  for (const { name } of all) add(name);
  return order;
}

/** Signed-in browsers and folders, which belong to one computer. */
export const LEFT_OUT = ["sessions", "repositories"];
const TABLES = tablesInOrder().filter((name) => !LEFT_OUT.includes(name));

const journalOf = async (folder: string) =>
  JSON.parse(await readFile(join(folder, "meta", "_journal.json"), "utf8")) as {
    entries: unknown[];
  };

const rowsOf = async <T>(db: Database, query: ReturnType<typeof sql>) =>
  ((await db.execute(query)) as { rows: T[] }).rows;

// backup.DATA.1
/** Reads every record at one moment. The private key is never in here. */
export async function readBackup(db: Database): Promise<Backup> {
  const { entries } = await journalOf(migrationsFolder);
  const tables = await db.transaction(
    async (tx) => {
      const found: Backup["tables"] = {};
      for (const name of TABLES) {
        const rows = await rowsOf<{ record: Record<string, unknown> }>(
          tx,
          sql`SELECT row_to_json(t) AS record FROM ${sql.identifier(name)} t`,
        );
        found[name] = rows.map(({ record }) => record);
      }
      return found;
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
  return {
    format: FORMAT,
    version: 1,
    migrations: entries.length,
    createdAt: new Date().toISOString(),
    tables,
  };
}

/** Reads a backup from a data folder that no server is using. */
export async function backupFolder(folder: string): Promise<Backup> {
  if (!hasData(folder)) throw new Error(`There is no data in ${folder}.`);
  const lock = await claim(folder);
  try {
    const { db, close } = await openDatabase(folder);
    try {
      return await readBackup(db);
    } finally {
      await close();
    }
  } finally {
    await lock.release();
  }
}

export function parseBackup(text: string): Backup {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error("This file is not a backup, or is not complete.");
  }
  const result = backupSchema.safeParse(json);
  if (!result.success) {
    const version = (json as { version?: unknown } | null)?.version;
    throw new Error(
      typeof version === "number" && version > 1
        ? "This backup was made by a newer version. Update first."
        : "This file is not a backup, or is not complete.",
    );
  }
  const unknown = Object.keys(result.data.tables).filter(
    (name) => !TABLES.includes(name),
  );
  if (unknown.length > 0) {
    throw new Error(`This backup has unknown records: ${unknown.join(", ")}.`);
  }
  return result.data;
}

async function load(db: Database, { tables }: Backup) {
  await db.transaction(async (tx) => {
    for (const name of TABLES) {
      const rows = tables[name] ?? [];
      if (rows.length === 0) continue;
      const table = sql.identifier(name);
      await tx.execute(sql`
        INSERT INTO ${table} SELECT * FROM
        json_populate_recordset(NULL::${table}, ${JSON.stringify(rows)}::json)`);
      if (!rows[0] || !("position" in rows[0])) continue;
      // New records must come after the restored ones.
      await tx.execute(sql`
        SELECT setval(pg_get_serial_sequence(${name}, 'position'), max(position))
        FROM ${table}`);
    }
  });
}

/** Loads a backup into a data folder that has no data yet. */
export async function restoreFolder(folder: string, backup: Backup) {
  const journal = await journalOf(migrationsFolder);
  if (backup.migrations > journal.entries.length) {
    throw new Error("This backup was made by a newer version. Update first.");
  }
  const key = join(folder, KEY_FILE);
  const full = `${folder} already has data, and a restore never replaces any. Move that folder away first, or set PLANNER_DATA_DIR to an empty one.`;
  if (hasData(folder) || existsSync(key)) throw new Error(full);
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const lock = await claim(folder);
  const old = await mkdtemp(join(tmpdir(), "planner-restore-"));
  try {
    if (hasData(folder) || existsSync(key)) throw new Error(full);
    try {
      // The tables first look as they did then, and are updated afterwards.
      await cp(migrationsFolder, old, { recursive: true });
      const entries = journal.entries.slice(0, backup.migrations);
      await writeFile(
        join(old, "meta", "_journal.json"),
        JSON.stringify({ ...journal, entries }),
      );
      const { db, close } = await openDatabase(folder, old);
      try {
        await load(db, backup);
      } finally {
        await close();
      }
      if (backup.migrations < journal.entries.length) {
        await (await openDatabase(folder)).close();
      }
      if (backup.signingKey) await saveKey(key, backup.signingKey);
    } catch (error) {
      // Nothing was here before, so this only removes a half-done restore.
      await rm(join(folder, "database"), { recursive: true, force: true });
      throw error;
    }
  } finally {
    await rm(old, { recursive: true, force: true });
    await lock.release();
  }
}

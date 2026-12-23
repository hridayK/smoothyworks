import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PRODUCT_NAME } from "@planner/schema/product";
import { dataFolder, findRunning } from "@planner/server";
import {
  type Backup,
  backupFolder,
  KEY_FILE,
  parseBackup,
  restoreFolder,
  saveKey,
} from "@planner/server/backup";
import { ask } from "./local.ts";

export type BackupOptions = { includeKey?: boolean };

// backup.DATA.1
/** Writes a backup, through the server when it is running. */
export async function backup(
  file: string | undefined,
  { includeKey }: BackupOptions,
): Promise<string[]> {
  const folder = dataFolder();
  const records = (await findRunning(folder))
    ? (await ask<Backup>("GET", "/backup")).answer
    : await backupFolder(folder);
  if (includeKey) {
    records.signingKey = await readFile(join(folder, KEY_FILE), "utf8");
  }
  const day = records.createdAt.slice(0, 10);
  const target = resolve(file ?? `${PRODUCT_NAME}-backup-${day}.json`);
  try {
    // Only this user can open it, as it holds every plan and maybe the key.
    await saveKey(target, `${JSON.stringify(records)}\n`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new Error(`${target} already exists. Choose another name.`);
  }
  return [
    `Saved ${count(records)} to ${target}`,
    includeKey
      ? "It includes your private key. Anyone who has this file can approve plans as you."
      : "Your private key is not in it. Old approvals can still be checked without it.",
  ];
}

export async function restore(file: string): Promise<string[]> {
  const folder = dataFolder();
  const records = parseBackup(await readFile(resolve(file), "utf8"));
  await restoreFolder(folder, records);
  return [
    `Restored ${count(records)} to ${folder}`,
    records.signingKey
      ? "Your signing key was restored too."
      : "The backup has no private key, so a new one is made for new approvals.",
  ];
}

const count = ({ tables }: Backup) => {
  const all = Object.values(tables).reduce((sum, rows) => sum + rows.length, 0);
  return all === 1 ? "1 record" : `${all} records`;
};

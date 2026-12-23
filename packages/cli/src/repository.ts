import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { PRODUCT_NAME } from "@planner/schema/product";

const run = promisify(execFile);

/** Committed, so the project is found again in every clone. */
export const PROJECT_FILE = `${PRODUCT_NAME}.json`;

export async function git(folder: string, ...args: string[]) {
  try {
    const { stdout } = await run("git", ["-C", folder, ...args]);
    return stdout.trim();
  } catch {
    return null;
  }
}

/** The text of a file, or null when there is none. */
export async function readIfThere(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** The project ID in a project file. */
export function projectIn(text: string): string {
  let project: unknown;
  try {
    project = JSON.parse(text).project;
  } catch {
    // Reported below, together with a file that has no project.
  }
  if (typeof project === "string" && /^[0-9a-f-]{36}$/i.test(project)) {
    return project;
  }
  throw new Error(`${PROJECT_FILE} has no valid "project" ID.`);
}

/** The repository a file is in, if it uses the planner. */
export async function findRepository(path: string) {
  let folder = resolve(path);
  for (;;) {
    const text = await readIfThere(join(folder, PROJECT_FILE)).catch(
      () => null,
    );
    if (text !== null) return { root: folder, projectId: projectIn(text) };
    const parent = dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

/** The branch, or null when there is none, and the commit it is at. */
export async function findPlace(root: string) {
  const [branch, commit] = await Promise.all([
    git(root, "symbolic-ref", "--short", "-q", "HEAD"),
    git(root, "rev-parse", "-q", "--verify", "HEAD"),
  ]);
  return { branch, commit: commit || "none" };
}

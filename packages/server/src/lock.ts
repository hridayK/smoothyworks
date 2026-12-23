import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { PRODUCT_NAME } from "@planner/schema";

type Owner = { pid: number; url: string | null };

/** Thrown when the data folder is in use, because PGlite allows one user. */
export class AlreadyRunning extends Error {
  readonly url: string;
  constructor(url: string) {
    super(`${PRODUCT_NAME} is already running at ${url}`);
    this.url = url;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // The program exists, but belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

async function answers(url: string): Promise<boolean> {
  try {
    const response = await fetch(`${url}/api/health`, {
      signal: AbortSignal.timeout(1000),
    });
    const body = (await response.json()) as { name?: string } | null;
    return body?.name === PRODUCT_NAME;
  } catch {
    return false;
  }
}

/** Claims the data folder. A claim left behind by a crash is replaced. */
export async function claim(folder: string, patience = 10_000) {
  await mkdir(folder, { recursive: true });
  const file = join(folder, "running.json");
  const write = (owner: Owner, flag: "w" | "wx") =>
    writeFile(file, JSON.stringify(owner), { flag });
  const giveUp = Date.now() + patience;

  for (;;) {
    try {
      await write({ pid: process.pid, url: null }, "wx");
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    let owner: Owner | null = null;
    try {
      owner = JSON.parse(await readFile(file, "utf8"));
    } catch {
      // It is being written or removed right now. Look again shortly.
    }
    if (owner?.url && (await answers(owner.url))) {
      throw new AlreadyRunning(owner.url);
    }
    // A live program may still be starting. After a while it is taken to be
    // another program that was given the same number.
    const dead = owner !== null && !isAlive(owner.pid);
    if (dead || Date.now() > giveUp) await rm(file, { force: true });
    else await wait(200);
  }

  return {
    announce: (url: string) => write({ pid: process.pid, url }, "w"),
    release: () => rm(file, { force: true }),
  };
}

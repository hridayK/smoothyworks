import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { PRODUCT_NAME } from "@planner/schema/product";

type Owner = { pid: number; url: string | null } & Partial<
  Omit<Running, "url">
>;

/** What the command line needs to talk to the running server. */
export type Running = {
  url: string;
  /** Where the canvas is shown. */
  canvas: string;
  /** Where other devices on the network can open it, if they can. */
  network?: string;
  secret: string;
};

export const DEFAULT_PORT = 4317;

const FILE = "running.json";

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

/** Finds the server that uses this data folder, if one is running. */
export async function findRunning(folder: string): Promise<Running | null> {
  try {
    const owner: Owner = JSON.parse(await readFile(join(folder, FILE), "utf8"));
    const { url, canvas, network, secret } = owner;
    if (!url || !canvas || !secret || !(await answers(url))) return null;
    return { url, canvas, secret, ...(network && { network }) };
  } catch {
    return null;
  }
}

/** Claims the data folder. A claim left behind by a crash is replaced. */
export async function claim(folder: string, patience = 10_000) {
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, FILE);
  const write = (owner: Owner, flag: "w" | "wx") =>
    writeFile(file, JSON.stringify(owner), { flag, mode: 0o600 });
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
    announce: (running: Running) =>
      write({ pid: process.pid, ...running }, "w"),
    release: () => rm(file, { force: true }),
  };
}

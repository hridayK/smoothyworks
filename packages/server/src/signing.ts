import { execFile } from "node:child_process";
import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from "node:crypto";
import { chmod, open, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { and, eq } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { signingKeys } from "./tables.ts";

export type Signer = {
  keyId: string;
  publicKey: string;
  sign: (message: string) => string;
};

export const KEY_FILE = "signing-key.pem";
const run = promisify(execFile);

/** Lets only the current user open a file. */
async function protect(file: string) {
  if (process.platform !== "win32") return chmod(file, 0o600);
  // Windows ignores file modes, so this replaces the access list instead.
  // Full paths, because Git Bash has another "whoami" that comes first.
  const system = join(process.env.SystemRoot ?? "C:\\Windows", "System32");
  const { stdout } = await run(join(system, "whoami.exe"), [
    "/user",
    "/fo",
    "csv",
    "/nh",
  ]);
  const user = stdout.match(/S-1-[\d-]+/)?.[0];
  if (!user) throw new Error("The current Windows user could not be found.");
  await run(join(system, "icacls.exe"), [
    file,
    "/inheritance:r",
    "/grant:r",
    `*${user}:F`,
  ]);
}

async function createKey(file: string): Promise<string> {
  const { privateKey } = generateKeyPairSync("ed25519");
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  await saveKey(file, pem);
  return pem;
}

/** Writes a new file that only the current user can open. */
export async function saveKey(file: string, text: string) {
  const handle = await open(file, "wx", 0o600);
  try {
    await protect(file); // Before the key is in it.
    await handle.writeFile(text);
    await handle.sync();
  } catch (error) {
    await handle.close();
    await rm(file, { force: true });
    throw error;
  }
  await handle.close();
}

// approve.SIGN.1
/** Opens this person's key, or makes one on the first run. */
export async function openSigner(
  db: Database,
  personId: string,
  folder: string,
): Promise<Signer> {
  const file = join(folder, KEY_FILE);
  let pem: string;
  try {
    pem = await readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    pem = await createKey(file);
  }
  const privateKey = createPrivateKey(pem);
  const publicKey = createPublicKey(privateKey)
    .export({ type: "spki", format: "der" })
    .toString("base64");
  return {
    keyId: await registerKey(db, personId, publicKey),
    publicKey,
    sign: (message) =>
      sign(null, Buffer.from(message), privateKey).toString("base64"),
  };
}

/** Remembers the public key for good, so old approvals can be checked. */
async function registerKey(db: Database, personId: string, publicKey: string) {
  const [known] = await db
    .select({ id: signingKeys.id })
    .from(signingKeys)
    .where(
      and(
        eq(signingKeys.personId, personId),
        eq(signingKeys.publicKey, publicKey),
      ),
    );
  if (known) return known.id;
  const actor: Actor = { kind: "person", id: personId };
  return change(db, actor, async (tx) => {
    const id = crypto.randomUUID();
    await tx.insert(signingKeys).values({ id, personId, publicKey });
    return {
      result: id,
      event: { action: "key.create", subjectId: id, detail: { publicKey } },
    };
  });
}

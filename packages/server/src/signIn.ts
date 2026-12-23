import { and, eq, gt } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { Problem } from "./problem.ts";
import { hashSecret, newSecret } from "./secrets.ts";
import { sessions } from "./tables.ts";

export const SESSION_DAYS = 30;

// auth.PERSON.1
/** Links that sign a browser in once. They are forgotten on restart. */
export class SignInLinks {
  #unused = new Set<string>();

  create(): string {
    const token = newSecret();
    this.#unused.add(hashSecret(token));
    return token;
  }

  /** Takes the link out of use. Returns false if it was not usable. */
  use(token: string): boolean {
    return this.#unused.delete(hashSecret(token));
  }
}

export function createSession(db: Database, personId: string) {
  const token = newSecret();
  const actor: Actor = { kind: "person", id: personId };
  return change(db, actor, async (tx) => {
    const id = crypto.randomUUID();
    await tx.insert(sessions).values({
      id,
      personId,
      tokenHash: hashSecret(token),
      expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000),
    });
    return { result: token, event: { action: "session.start", subjectId: id } };
  });
}

export async function findSession(
  db: Database,
  token: string,
): Promise<Actor | null> {
  const [session] = await db
    .select({ personId: sessions.personId })
    .from(sessions)
    .where(
      and(
        eq(sessions.tokenHash, hashSecret(token)),
        gt(sessions.expiresAt, new Date()),
      ),
    );
  return session ? { kind: "person", id: session.personId } : null;
}

export const signedOut = () =>
  new Problem(401, { code: "signed-out", message: "You are not signed in." });

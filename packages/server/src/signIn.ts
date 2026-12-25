import { and, eq, gt } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { Problem } from "./problem.ts";
import { hashSecret, newCode, newSecret } from "./secrets.ts";
import { sessions } from "./tables.ts";

export const SESSION_DAYS = 30;
export const SHORT_LINK_MINUTES = 10;

// auth.PERSON.1
/** Links that sign a browser in once. They are forgotten on restart. */
export class SignInLinks {
  /** When each link stops working, by the hash of its token. */
  #unused = new Map<string, number>();

  create(): string {
    const token = newSecret();
    this.#unused.set(hashSecret(token), Number.POSITIVE_INFINITY);
    return token;
  }

  // server.LAN.1
  /** A link that can be typed. It is easier to guess, so it expires. */
  createShort(): string {
    const token = newCode();
    const expires = Date.now() + SHORT_LINK_MINUTES * 60 * 1000;
    this.#unused.set(hashSecret(token), expires);
    return token;
  }

  /** Takes the link out of use. Returns false if it was not usable. */
  use(token: string): boolean {
    const hash = hashSecret(token);
    const expires = this.#unused.get(hash) ?? 0;
    this.#unused.delete(hash);
    return Date.now() < expires;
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

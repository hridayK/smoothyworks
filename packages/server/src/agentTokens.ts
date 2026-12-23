import { type AgentToken, PRODUCT_NAME } from "@planner/schema";
import { and, asc, eq, isNull } from "drizzle-orm";
import { type Actor, change } from "./audit.ts";
import type { Database } from "./database.ts";
import { notFound } from "./problem.ts";
import { hashSecret, newSecret } from "./secrets.ts";
import { agentTokens } from "./tables.ts";

// auth.AGENT.1
/** Makes a token for an agent. It is returned once and cannot be read again. */
export function createAgentToken(db: Database, actor: Actor, name: string) {
  const token = `${PRODUCT_NAME}_${newSecret()}`;
  return change(db, actor, async (tx) => {
    const id = crypto.randomUUID();
    await tx.insert(agentTokens).values({
      id,
      name,
      createdBy: actor.id,
      tokenHash: hashSecret(token),
    });
    return {
      result: { id, token },
      event: { action: "token.create", subjectId: id, detail: { name } },
    };
  });
}

export async function listAgentTokens(db: Database): Promise<AgentToken[]> {
  const rows = await db
    .select()
    .from(agentTokens)
    .orderBy(asc(agentTokens.createdAt));
  return rows.map(({ id, name, createdAt, revokedAt }) => ({
    id,
    name,
    createdAt: createdAt.toISOString(),
    revokedAt: revokedAt?.toISOString() ?? null,
  }));
}

export function revokeAgentToken(db: Database, actor: Actor, id: string) {
  return change(db, actor, async (tx) => {
    const [revoked] = await tx
      .update(agentTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(agentTokens.id, id), isNull(agentTokens.revokedAt)))
      .returning();
    if (!revoked) throw notFound("active token");
    return {
      result: { id },
      event: {
        action: "token.revoke",
        subjectId: id,
        detail: { name: revoked.name },
      },
    };
  });
}

/** Checked on every request, so a revoked token stops working at once. */
export async function findAgent(
  db: Database,
  token: string,
): Promise<Actor | null> {
  const [found] = await db
    .select({ id: agentTokens.id })
    .from(agentTokens)
    .where(
      and(
        eq(agentTokens.tokenHash, hashSecret(token)),
        isNull(agentTokens.revokedAt),
      ),
    );
  return found ? { kind: "agent", id: found.id } : null;
}

import { and, asc, eq, isNull } from "drizzle-orm";
import type { Database } from "./database.ts";
import { readPlan } from "./plans.ts";
import { plans, projects } from "./tables.ts";

const MOST = 10;

// mcp.TOOLS.1
/** Finds plans by any of the words, best match first. */
export async function searchPlans(
  db: Database,
  projectId: string | undefined,
  query: string,
) {
  const words = [
    ...new Set(query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []),
  ];
  const score = (text: string) => {
    const lower = text.toLowerCase();
    return words.filter((word) => lower.includes(word)).length;
  };
  const rows = await db
    .select({ id: plans.id })
    .from(plans)
    .innerJoin(projects, eq(projects.id, plans.projectId))
    .where(
      and(
        isNull(projects.deletedAt),
        isNull(plans.archivedAt),
        isNull(plans.deletedAt),
        projectId ? eq(plans.projectId, projectId) : undefined,
      ),
    )
    .orderBy(asc(plans.createdAt));
  const found = await Promise.all(
    rows.map(async ({ id }) => {
      const { plan, feature, revision, approved, projectId } = await readPlan(
        db,
        id,
      );
      const text = [
        feature,
        plan.title,
        plan.summary,
        ...plan.nodes.flatMap((node) => [node.title, node.description]),
        ...plan.steps.map((step) => step.text),
        ...plan.decisions.map((decision) => JSON.stringify(decision)),
      ].join("\n");
      return {
        score: score(text),
        planId: id,
        projectId,
        feature,
        title: plan.title,
        summary: plan.summary,
        revision,
        approved,
        decisions: plan.decisions.filter(
          (decision) =>
            words.length === 0 || score(JSON.stringify(decision)) > 0,
        ),
      };
    }),
  );
  return found
    .filter((plan) => words.length === 0 || plan.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MOST)
    .map(({ score: _, ...plan }) => plan);
}

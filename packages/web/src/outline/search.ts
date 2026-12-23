import type { Plan, PlanNode, PlanStep } from "@planner/schema";

export type OutlineGroup = {
  node: PlanNode;
  nodeMatches: boolean;
  steps: PlanStep[];
};

function matcher(query: string) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (...texts: string[]) => {
    const text = texts.join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  };
}

/** Lists nodes with their active steps, keeping only what matches every word. */
export function searchOutline(plan: Plan, query: string): OutlineGroup[] {
  const matches = matcher(query);
  return plan.nodes
    .map((node) => ({
      node,
      nodeMatches: matches(node.id, node.title, node.description),
      steps: plan.steps.filter(
        (step) =>
          step.nodeId === node.id &&
          !step.retired &&
          matches(step.id, step.text),
      ),
    }))
    .filter((group) => group.nodeMatches || group.steps.length > 0);
}

/** Lists retired steps, including those whose node was deleted. */
export function searchRetired(plan: Plan, query: string): PlanStep[] {
  const matches = matcher(query);
  return plan.steps.filter(
    (step) => step.retired && matches(step.id, step.text),
  );
}

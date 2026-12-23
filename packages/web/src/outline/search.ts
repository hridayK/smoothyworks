import type { Plan, PlanNode, PlanStep } from "@planner/schema";

export type OutlineGroup = {
  node: PlanNode;
  nodeMatches: boolean;
  steps: PlanStep[];
};

/** Lists nodes with their active steps, keeping only what matches every word. */
export function searchOutline(plan: Plan, query: string): OutlineGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (...texts: string[]) => {
    const text = texts.join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  };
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

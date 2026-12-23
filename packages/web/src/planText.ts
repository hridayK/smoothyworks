import type { Plan } from "@planner/schema";
import { NODE_KINDS } from "./canvas/nodeKinds.tsx";

// canvas.TEXT.1
/** Writes the whole plan as plain text, the way an agent would present it. */
export function planText(plan: Plan): string {
  const titleOf = (id: string) =>
    plan.nodes.find((node) => node.id === id)?.title ?? id;
  const lines = [plan.title, "", plan.summary, "", "COMPONENTS"];

  plan.nodes.forEach((node, index) => {
    lines.push(
      "",
      `${index + 1}. ${node.title} (${NODE_KINDS[node.type].label})`,
    );
    if (node.description) lines.push(`   ${node.description}`);
    for (const step of plan.steps) {
      if (step.nodeId === node.id && !step.retired) {
        lines.push(`   - ${step.id}: ${step.text}`);
      }
    }
  });

  if (plan.links.length > 0) {
    lines.push("", "CONNECTIONS", "");
    for (const link of plan.links) {
      const label = link.label && `: ${link.label}`;
      lines.push(`- ${titleOf(link.from)} to ${titleOf(link.to)}${label}`);
    }
  }

  if (plan.decisions.length > 0) {
    lines.push("", "DECISIONS", "");
    for (const decision of plan.decisions) {
      lines.push(`- Use ${decision.choice}. ${decision.reason}`);
      for (const { option, why } of decision.rejected) {
        lines.push(`  Rejected: ${option}. ${why}`);
      }
    }
  }

  const retired = plan.steps.filter((step) => step.retired);
  if (retired.length > 0) {
    lines.push("", "RETIRED STEPS", "");
    for (const step of retired) lines.push(`- ${step.id}: ${step.text}`);
  }
  return `${lines.join("\n")}\n`;
}

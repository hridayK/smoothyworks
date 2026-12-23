import { z } from "zod";
import {
  type Plan,
  type PlanStep,
  planShape,
  STEP_ID_PATTERN,
  stepIdSchema,
} from "./plan.ts";

/** A bigger plan is hard to review in one sitting. */
export const MAX_PROPOSED_NODES = 30;

const words = z.string().trim().min(1, "This cannot be empty.");
const { nodes, links, decisions } = planShape.shape;

// mcp.TOOLS.1
/**
 * A full plan as an agent writes it. The server fills in the rest: the
 * project, the feature, the positions and the steps that are no longer used.
 */
export const proposalShape = {
  title: words.describe("A short name for the feature."),
  summary: words.describe(
    "What this builds and why, in two or three sentences.",
  ),
  nodes: nodes.describe(
    "The parts of the system. Say in each description what the part does. Keep the ID of a part that stays.",
  ),
  links: links.describe(
    'How the parts connect, from node ID to node ID. The label says what passes between them, such as "publishes an event".',
  ),
  steps: z
    .array(
      z.strictObject({
        id: stepIdSchema,
        nodeId: z.string(),
        text: words,
      }),
    )
    .describe(
      'What must be true when the work is done, one testable statement each. An ID is "<feature>.<SECTION>.<number>", such as "notifications.ACCESS.1". Keep the ID of a step that stays. Never use the ID of a removed step again.',
    ),
  decisions: decisions.describe(
    "Choices worth remembering, with the reason and the options that were rejected.",
  ),
};
export type Proposal = z.infer<z.ZodObject<typeof proposalShape>>;

/** A plan the way an agent sends it back, without what the server fills in. */
export function asProposal(plan: Plan): Proposal {
  const { title, summary, nodes, links, decisions } = plan;
  const steps = plan.steps.flatMap(({ id, nodeId, text, retired }) =>
    retired || nodeId === null ? [] : [{ id, nodeId, text }],
  );
  return { title, summary, nodes, links, steps, decisions };
}

/**
 * Puts a proposal in place of an earlier version of the plan. Steps that are
 * left out are retired, so their IDs are never used for something else.
 */
export function applyProposal(before: Plan, proposal: Proposal) {
  const kept = new Set(proposal.steps.map((step) => step.id));
  const nodeIds = new Set(proposal.nodes.map((node) => node.id));
  const gone = before.steps.filter((step) => !kept.has(step.id));
  const plan: Plan = {
    ...before,
    ...proposal,
    steps: [
      ...proposal.steps.map((step): PlanStep => ({ ...step, retired: false })),
      ...gone.map((step) => ({
        ...step,
        nodeId:
          step.nodeId !== null && nodeIds.has(step.nodeId) ? step.nodeId : null,
        retired: true,
      })),
    ],
    layout: Object.fromEntries(
      Object.entries(before.layout).filter(([id]) => nodeIds.has(id)),
    ),
  };
  return {
    plan,
    /** Steps that this proposal retires. */
    retired: gone.filter((step) => !step.retired).map((step) => step.id),
  };
}

// mcp.TOOLS.2
/** What an agent must fix, beyond what is wrong with the plan itself. */
export function proposalErrors(before: Plan, proposal: Proposal) {
  const errors: { path: string; message: string }[] = [];
  const count = proposal.nodes.length;
  if (count === 0) {
    errors.push({
      path: "nodes",
      message: "The plan has no nodes. Add at least one.",
    });
  }
  if (count > MAX_PROPOSED_NODES) {
    errors.push({
      path: "nodes",
      message: `The plan has ${count} nodes. The most a person can review well is ${MAX_PROPOSED_NODES}. Split it into smaller features, start a plan for each with start_plan, and propose them one at a time.`,
    });
  }
  const retired = new Set(
    before.steps.filter((step) => step.retired).map((step) => step.id),
  );
  const used = [...before.steps, ...proposal.steps].map((step) => step.id);
  proposal.steps.forEach((step, index) => {
    if (!retired.has(step.id)) return;
    errors.push({
      path: `steps.${index}.id`,
      message: `The ID "${step.id}" belongs to a removed step and cannot be used again. Use "${nextId(step.id, used)}".`,
    });
  });
  return errors;
}

/** The first number in the same section that was never used. */
function nextId(id: string, used: string[]): string {
  const section = id.slice(0, id.lastIndexOf(".") + 1);
  const numbers = used
    .filter((other) => STEP_ID_PATTERN.test(other) && other.startsWith(section))
    .map((other) => Number(other.slice(section.length)));
  return section + (Math.max(0, ...numbers) + 1);
}

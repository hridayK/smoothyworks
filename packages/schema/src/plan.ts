import { z } from "zod";

export const NODE_TYPES = [
  "api",
  "queue",
  "consumer",
  "database",
  "job",
  "ui",
  "external",
  "other",
] as const;

export const FEATURE_PATTERN = /^[a-z][a-z0-9-]*$/;
export const STEP_ID_PATTERN =
  /^[a-z][a-z0-9-]*\.[A-Z][A-Z0-9_]*\.[1-9][0-9]*$/;

const id = z.string().min(1, "An ID cannot be empty.");

const nodeSchema = z.strictObject({
  id,
  type: z.enum(NODE_TYPES),
  title: z.string(),
  description: z.string(),
  group: z.string().optional(),
});

const linkSchema = z.strictObject({
  id,
  from: z.string(),
  to: z.string(),
  label: z.string(),
});

export const stepIdSchema = z
  .string()
  .regex(STEP_ID_PATTERN, 'A step ID must look like "notifications.ACCESS.1".');

const stepSchema = z.strictObject({
  id: stepIdSchema,
  nodeId: z.string().nullable(),
  text: z.string(),
  retired: z.boolean(),
});

const decisionSchema = z.strictObject({
  id,
  choice: z.string(),
  reason: z.string(),
  rejected: z.array(z.strictObject({ option: z.string(), why: z.string() })),
});

export const planShape = z.strictObject({
  schemaVersion: z.literal(1),
  project: id,
  feature: z
    .string()
    .regex(
      FEATURE_PATTERN,
      "A feature must start with a lowercase letter and use only lowercase letters, numbers and hyphens.",
    ),
  title: z.string(),
  summary: z.string(),
  nodes: z.array(nodeSchema),
  links: z.array(linkSchema),
  steps: z.array(stepSchema),
  decisions: z.array(decisionSchema),
  layout: z.record(
    z.string(),
    z.strictObject({ x: z.number(), y: z.number() }),
  ),
});

export type Plan = z.infer<typeof planShape>;
export type NodeType = (typeof NODE_TYPES)[number];
export type PlanNode = Plan["nodes"][number];
export type PlanLink = Plan["links"][number];
export type PlanStep = Plan["steps"][number];
export type Decision = Plan["decisions"][number];

export type PlanError = { path: string; message: string };
export type ParsedPlan =
  { ok: true; plan: Plan } | { ok: false; errors: PlanError[] };

// schema.PLAN.1
export const planSchema = planShape.superRefine((plan, context) => {
  const report = (path: (string | number)[], message: string) =>
    context.addIssue({ code: "custom", path, message });

  for (const list of ["nodes", "links", "steps", "decisions"] as const) {
    const seen = new Set<string>();
    plan[list].forEach((item, index) => {
      if (seen.has(item.id)) {
        report([list, index, "id"], `The ID "${item.id}" is used twice.`);
      }
      seen.add(item.id);
    });
  }

  const nodeIds = new Set(plan.nodes.map((node) => node.id));

  plan.links.forEach((link, index) => {
    for (const end of ["from", "to"] as const) {
      if (!nodeIds.has(link[end])) {
        report(
          ["links", index, end],
          `Link "${link.id}" points to a missing node, "${link[end]}".`,
        );
      }
    }
  });

  plan.steps.forEach((step, index) => {
    if (step.nodeId === null) {
      if (!step.retired) {
        report(
          ["steps", index, "nodeId"],
          `Step "${step.id}" has no node. Only a retired step can have none.`,
        );
      }
    } else if (!nodeIds.has(step.nodeId)) {
      report(
        ["steps", index, "nodeId"],
        `Step "${step.id}" is on a missing node, "${step.nodeId}".`,
      );
    }
    if (
      STEP_ID_PATTERN.test(step.id) &&
      step.id.split(".")[0] !== plan.feature
    ) {
      report(
        ["steps", index, "id"],
        `Step "${step.id}" must start with the plan's feature, "${plan.feature}".`,
      );
    }
  });
});

/** Checks unknown data and returns the plan, or every problem with its place. */
export function parsePlan(input: unknown): ParsedPlan {
  const result = planSchema.safeParse(input);
  if (result.success) return { ok: true, plan: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  };
}

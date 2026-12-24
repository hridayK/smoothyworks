import { z } from "zod";
import { type Plan, type PlanError, planSchema } from "./plan.ts";

export const targetSchema = z.strictObject({
  /** A comment on a revision asks for changes to the whole plan. */
  kind: z.enum(["node", "link", "step", "revision"]),
  id: z.string().min(1),
});

const commentSchema = z.strictObject({
  id: z.string().min(1),
  author: z.string().min(1),
  createdAt: z.iso.datetime(),
  text: z.string().min(1),
});

const threadSchema = z.strictObject({
  id: z.string().min(1),
  target: targetSchema,
  resolved: z.boolean(),
  comments: z.array(commentSchema).min(1),
});

export const planFileSchema = z.strictObject({
  plan: planSchema,
  comments: z.array(threadSchema),
});

/** One thing on the canvas that can be selected, centred or commented on. */
export type Target = z.infer<typeof targetSchema>;
export type Comment = z.infer<typeof commentSchema>;
export type Thread = z.infer<typeof threadSchema>;
// approve.REQUEST.1
/** The open request for changes to a revision, which keeps it from approval. */
export const requestedChanges = (threads: Thread[], revisionId: string) =>
  threads.find(
    ({ target, resolved }) =>
      !resolved && target.kind === "revision" && target.id === revisionId,
  );

export type PlanFile = { plan: Plan; comments: Thread[] };

export type ParsedPlanFile =
  { ok: true; file: PlanFile } | { ok: false; errors: PlanError[] };

// canvas.SAVE.1
/** Reads a saved or exported file, or a plan on its own. */
export function parsePlanFile(input: unknown): ParsedPlanFile {
  const isPlan =
    typeof input === "object" && input !== null && "schemaVersion" in input;
  const result = isPlan
    ? planSchema.transform((plan) => ({ plan, comments: [] })).safeParse(input)
    : planFileSchema.safeParse(input);
  if (result.success) return { ok: true, file: result.data };
  return {
    ok: false,
    errors: result.error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    })),
  };
}

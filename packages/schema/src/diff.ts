import type { Plan, PlanStep } from "./plan.ts";

export type Change = "added" | "removed" | "changed";
export type FieldChange = { name: string; before: string; after: string };
export type ItemChange = {
  kind: "plan" | "node" | "link" | "step" | "decision";
  id: string;
  change: Change;
  /** A name for people: the title of a node, the text of a step. */
  label: string;
  /** What is different. Empty for added and removed items. */
  fields: FieldChange[];
};

type Described = { id: string; label: string; fields: Record<string, string> };

/** Lists everything in a plan that a person reads, by kind. */
function describe(plan: Plan): Record<ItemChange["kind"], Described[]> {
  const titles = new Map(plan.nodes.map((node) => [node.id, node.title]));
  const title = (id: string | null) => (id && titles.get(id)) || (id ?? "");
  return {
    plan: [
      {
        id: plan.feature,
        label: plan.title,
        fields: { Title: plan.title, Summary: plan.summary },
      },
    ],
    node: plan.nodes.map((node) => ({
      id: node.id,
      label: node.title,
      fields: {
        Title: node.title,
        Type: node.type,
        Description: node.description,
        Group: node.group ?? "",
      },
    })),
    link: plan.links.map((link) => ({
      id: link.id,
      label: link.label || `${title(link.from)} to ${title(link.to)}`,
      fields: { Label: link.label, From: link.from, To: link.to },
    })),
    // A retired step is no longer part of the work, so it counts as removed.
    step: plan.steps
      .filter((step) => !step.retired)
      .map((step) => ({
        id: step.id,
        label: step.text,
        fields: { Text: step.text, Node: step.nodeId ?? "" },
      })),
    decision: plan.decisions.map((decision) => ({
      id: decision.id,
      label: decision.choice,
      fields: {
        Choice: decision.choice,
        Reason: decision.reason,
        Rejected: decision.rejected
          .map(({ option, why }) => `${option}: ${why}`)
          .join("\n"),
      },
    })),
  };
}

// approve.DIFF.1
/**
 * Lists what changed between two versions of a plan. Items are matched by ID,
 * so new wording is a change, not a removal and an addition. Moving nodes on
 * the canvas is not listed, as it needs no approval.
 */
export function diffPlans(before: Plan, after: Plan): ItemChange[] {
  const old = describe(before);
  const now = describe(after);
  return (Object.keys(now) as ItemChange["kind"][]).flatMap((kind) => {
    const oldById = new Map(old[kind].map((item) => [item.id, item]));
    const nowIds = new Set(now[kind].map((item) => item.id));
    const kept = now[kind].flatMap(({ id, label, fields }): ItemChange[] => {
      const earlier = oldById.get(id);
      if (!earlier) return [{ kind, id, change: "added", label, fields: [] }];
      const different = Object.entries(fields)
        .map(([name, value]) => ({
          name,
          before: earlier.fields[name] ?? "",
          after: value,
        }))
        .filter((field) => field.before !== field.after);
      if (different.length === 0) return [];
      return [{ kind, id, change: "changed", label, fields: different }];
    });
    const gone = old[kind]
      .filter((item) => !nowIds.has(item.id))
      .map(
        ({ id, label }): ItemChange => ({
          kind,
          id,
          change: "removed",
          label,
          fields: [],
        }),
      );
    return [...kept, ...gone];
  });
}

/** The newer plan plus everything it dropped, so both can be drawn at once. */
export function mergePlans(before: Plan, after: Plan): Plan {
  const missing = <T extends { id: string }>(old: T[], now: T[]) => {
    const ids = new Set(now.map((item) => item.id));
    return old.filter((item) => !ids.has(item.id));
  };
  const active = (steps: PlanStep[]) => steps.filter((step) => !step.retired);
  const steps = active(after.steps);
  return {
    ...after,
    nodes: [...after.nodes, ...missing(before.nodes, after.nodes)],
    links: [...after.links, ...missing(before.links, after.links)],
    steps: [...steps, ...missing(active(before.steps), steps)],
    layout: { ...before.layout, ...after.layout },
  };
}

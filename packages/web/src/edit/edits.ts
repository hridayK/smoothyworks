import type { Plan, PlanLink, PlanNode } from "@planner/schema";
import { type Point, positionsOf } from "../canvas/layout.ts";

// Each function returns a new, valid plan and leaves the old one untouched,
// so undo only has to keep earlier plans.

const round = ({ x, y }: Point): Point => ({
  x: Math.round(x),
  y: Math.round(y),
});

// canvas.EDIT.1
export function addNode(plan: Plan, id: string, at: Point): Plan {
  return {
    ...plan,
    nodes: [
      ...plan.nodes,
      { id, type: "other", title: "New node", description: "" },
    ],
    layout: { ...positionsOf(plan), [id]: round(at) },
  };
}

export function moveNode(plan: Plan, id: string, to: Point): Plan {
  return { ...plan, layout: { ...positionsOf(plan), [id]: round(to) } };
}

export function updateNode(
  plan: Plan,
  id: string,
  changes: Partial<Omit<PlanNode, "id">>,
): Plan {
  return {
    ...plan,
    nodes: plan.nodes.map((node) =>
      node.id === id ? { ...node, ...changes } : node,
    ),
  };
}

/** Deletes a node and its links. Its steps are retired, so IDs stay used. */
export function deleteNode(plan: Plan, id: string): Plan {
  const { [id]: _removed, ...layout } = positionsOf(plan);
  return {
    ...plan,
    nodes: plan.nodes.filter((node) => node.id !== id),
    links: plan.links.filter((link) => link.from !== id && link.to !== id),
    steps: plan.steps.map((step) =>
      step.nodeId === id ? { ...step, nodeId: null, retired: true } : step,
    ),
    layout,
  };
}

export function canConnect(plan: Plan, from: string, to: string): boolean {
  return (
    from !== to &&
    !plan.links.some((link) => link.from === from && link.to === to)
  );
}

export function addLink(
  plan: Plan,
  id: string,
  from: string,
  to: string,
): Plan {
  if (!canConnect(plan, from, to)) return plan;
  return { ...plan, links: [...plan.links, { id, from, to, label: "" }] };
}

export function updateLink(
  plan: Plan,
  id: string,
  changes: Partial<Pick<PlanLink, "label">>,
): Plan {
  return {
    ...plan,
    links: plan.links.map((link) =>
      link.id === id ? { ...link, ...changes } : link,
    ),
  };
}

export function deleteLink(plan: Plan, id: string): Plan {
  return { ...plan, links: plan.links.filter((link) => link.id !== id) };
}

export const SECTION_PATTERN = /^[A-Z][A-Z0-9_]*$/;

// canvas.EDIT.2
/** The next free ID in a section. Retired steps count, so none is reused. */
export function nextStepId(plan: Plan, section: string): string {
  const prefix = `${plan.feature}.${section}.`;
  const used = plan.steps
    .filter((step) => step.id.startsWith(prefix))
    .map((step) => Number(step.id.slice(prefix.length)));
  return `${prefix}${Math.max(0, ...used) + 1}`;
}

export function addStep(
  plan: Plan,
  nodeId: string,
  section: string,
  text: string,
): Plan {
  const id = nextStepId(plan, section);
  return {
    ...plan,
    steps: [...plan.steps, { id, nodeId, text, retired: false }],
  };
}

export function updateStep(plan: Plan, id: string, text: string): Plan {
  return {
    ...plan,
    steps: plan.steps.map((step) =>
      step.id === id ? { ...step, text } : step,
    ),
  };
}

export function retireStep(plan: Plan, id: string): Plan {
  return {
    ...plan,
    steps: plan.steps.map((step) =>
      step.id === id ? { ...step, retired: true } : step,
    ),
  };
}

import {
  NODE_TYPES,
  type Plan,
  type PlanLink,
} from "../packages/schema/src/index.ts";

/** Generates a valid plan with no saved positions, three steps on each node. */
export function largePlan(size = 40): Plan {
  const numbers = Array.from({ length: size }, (_, index) => index);
  const link = (from: number, to: number): PlanLink => ({
    id: `l${from}-${to}`,
    from: `n${from}`,
    to: `n${to}`,
    label: `sends result ${from} to ${to}`,
  });
  return {
    schemaVersion: 1,
    project: "generated",
    feature: "large",
    title: "Generated plan",
    summary: "",
    nodes: numbers.map((n) => ({
      id: `n${n}`,
      type: NODE_TYPES[n % NODE_TYPES.length] ?? "other",
      title: `Component ${n}`,
      description: `Does job ${n}.`,
    })),
    links: [
      ...numbers.slice(1).map((n) => link(Math.floor((n - 1) / 3), n)),
      ...numbers
        .slice(0, -20)
        .filter((n) => n % 4 === 0)
        .map((n) => link(n, n + 20)),
    ],
    steps: numbers.flatMap((n) =>
      [1, 2, 3].map((k) => ({
        id: `large.PART${n}.${k}`,
        nodeId: `n${n}`,
        text: `Component ${n} handles case ${k} of the work.`,
        retired: false,
      })),
    ),
    decisions: [],
    layout: {},
  };
}

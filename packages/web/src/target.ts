import type { Target } from "@planner/schema";

export type { Target };

export function isTarget(
  target: Target | null,
  kind: Target["kind"],
  id: string,
): boolean {
  return target?.kind === kind && target.id === id;
}

import type { Target, Thread } from "@planner/schema";
import { isTarget } from "../target.ts";

// canvas.COMMENT.1
/** Comments point at an ID, not a place, so they follow whatever they are on. */
export function openCount(
  threads: Thread[],
  kind: Target["kind"],
  id: string,
): number {
  return threads.filter(
    (thread) => !thread.resolved && isTarget(thread.target, kind, id),
  ).length;
}

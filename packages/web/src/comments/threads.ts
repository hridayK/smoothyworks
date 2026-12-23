import type { Comment, Target, Thread } from "@planner/schema";
import { isTarget } from "../target.ts";

// canvas.COMMENT.1
// Comments point at an ID, not a place, so they follow whatever they are on.

export function startThread(
  threads: Thread[],
  id: string,
  target: Target,
  comment: Comment,
): Thread[] {
  return [...threads, { id, target, resolved: false, comments: [comment] }];
}

export function reply(
  threads: Thread[],
  id: string,
  comment: Comment,
): Thread[] {
  return threads.map((thread) =>
    thread.id === id
      ? { ...thread, comments: [...thread.comments, comment] }
      : thread,
  );
}

export function setResolved(
  threads: Thread[],
  id: string,
  resolved: boolean,
): Thread[] {
  return threads.map((thread) =>
    thread.id === id ? { ...thread, resolved } : thread,
  );
}

export function openCount(
  threads: Thread[],
  kind: Target["kind"],
  id: string,
): number {
  return threads.filter(
    (thread) => !thread.resolved && isTarget(thread.target, kind, id),
  ).length;
}

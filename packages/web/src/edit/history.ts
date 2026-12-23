import { useCallback, useState } from "react";

export type History<T> = { past: T[]; present: T; future: T[] };

export function startHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

export function record<T>(history: History<T>, next: T): History<T> {
  if (Object.is(next, history.present)) return history;
  return {
    past: [...history.past, history.present],
    present: next,
    future: [],
  };
}

export function undo<T>(history: History<T>): History<T> {
  const previous = history.past.at(-1);
  if (previous === undefined) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redo<T>(history: History<T>): History<T> {
  const [next, ...future] = history.future;
  if (next === undefined) return history;
  return { past: [...history.past, history.present], present: next, future };
}

export function useHistory<T>(initial: T) {
  const [history, setHistory] = useState(() => startHistory(initial));
  return {
    present: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    edit: useCallback(
      (change: (now: T) => T) =>
        setHistory((old) => record(old, change(old.present))),
      [],
    ),
    undo: useCallback(() => setHistory((old) => undo(old)), []),
    redo: useCallback(() => setHistory((old) => redo(old)), []),
  };
}

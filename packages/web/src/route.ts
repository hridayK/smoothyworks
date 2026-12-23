import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};
window.addEventListener("popstate", tell);

export function usePath(): string {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => window.location.pathname,
  );
}

export function goTo(path: string) {
  window.history.pushState(null, "", path);
  tell();
}

/** Goes to another page without leaving this one in the history. */
export function replaceWith(path: string) {
  window.history.replaceState(null, "", path);
  tell();
}

export const planPath = (id: string) => `/plans/${id}`;

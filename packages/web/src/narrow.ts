import { useSyncExternalStore } from "react";

/** The same width as "max-md" in the styles. */
const narrow = window.matchMedia("(width < 48rem)");

const watch = (changed: () => void) => {
  narrow.addEventListener("change", changed);
  return () => narrow.removeEventListener("change", changed);
};

// canvas.PHONE.1
/** Says whether the screen is as narrow as a phone. */
export const useNarrow = () =>
  useSyncExternalStore(watch, () => narrow.matches);

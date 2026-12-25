import { useSyncExternalStore } from "react";

/** The same as "phone" in styles.css. */
const narrow = window.matchMedia("(width < 48rem), (height < 30rem)");

const watch = (changed: () => void) => {
  narrow.addEventListener("change", changed);
  return () => narrow.removeEventListener("change", changed);
};

// canvas.PHONE.1
/** Says whether the screen is as small as a phone, upright or sideways. */
export const useNarrow = () =>
  useSyncExternalStore(watch, () => narrow.matches);

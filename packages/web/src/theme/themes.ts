import { PRODUCT_NAME } from "@planner/schema";

/** The themes to choose from. The colours of each are in themes.css. */
export const THEMES = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "contrast", label: "High contrast" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];
/** "system" follows the settings of the device. */
export type ThemeChoice = ThemeId | "system";

const KEY = `${PRODUCT_NAME}.theme`;
const moreContrast = "(prefers-contrast: more)";
const darkScheme = "(prefers-color-scheme: dark)";

let choice: ThemeChoice = "system";

export const themeChoice = () => choice;

export function resolveTheme(
  chosen: ThemeChoice,
  device: { contrast: boolean; dark: boolean },
): ThemeId {
  if (chosen !== "system") return chosen;
  if (device.contrast) return "contrast";
  return device.dark ? "dark" : "light";
}

function show() {
  document.documentElement.dataset.theme = resolveTheme(choice, {
    contrast: matchMedia(moreContrast).matches,
    dark: matchMedia(darkScheme).matches,
  });
}

// canvas.THEME.1
/** Shows the saved theme, and follows the device when it changes. */
export function startTheme() {
  try {
    const saved = localStorage.getItem(KEY);
    choice = THEMES.find(({ id }) => id === saved)?.id ?? "system";
  } catch {
    // Storage can be turned off. The device's settings are used instead.
  }
  for (const query of [moreContrast, darkScheme]) {
    matchMedia(query).addEventListener("change", show);
  }
  show();
}

export function chooseTheme(next: ThemeChoice) {
  choice = next;
  show();
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The choice still holds until the page is closed.
  }
}

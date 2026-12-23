import { type PlanFile, PRODUCT_NAME, parsePlanFile } from "@planner/schema";

const OLD_KEY = `${PRODUCT_NAME}.plan`;

/** The plan the first prototype kept in this browser, if there is one. */
export function oldBrowserPlan(): PlanFile | null {
  try {
    const saved = localStorage.getItem(OLD_KEY);
    const result = saved === null ? null : readFile(saved);
    return result?.ok ? result.file : null;
  } catch {
    return null; // Storage can be turned off.
  }
}

export const removeOldBrowserPlan = () => localStorage.removeItem(OLD_KEY);

// canvas.SAVE.1
export function readFile(text: string): ReturnType<typeof parsePlanFile> {
  try {
    return parsePlanFile(JSON.parse(text));
  } catch {
    return {
      ok: false,
      errors: [{ path: "", message: "This file is not JSON." }],
    };
  }
}

export function download(file: PlanFile) {
  const text = `${JSON.stringify(file, null, 2)}\n`;
  const url = URL.createObjectURL(
    new Blob([text], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${file.plan.feature}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

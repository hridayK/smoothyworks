import { type PlanFile, PRODUCT_NAME, parsePlanFile } from "@planner/schema";

const KEY = `${PRODUCT_NAME}.plan`;

export type Loaded = { file: PlanFile | null; problem: string | null };

// canvas.SAVE.1
/** Reads the plan saved in this browser. Data it cannot read is set aside. */
export function load(): Loaded {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === null) return { file: null, problem: null };
    const result = readFile(saved);
    if (result.ok) return { file: result.file, problem: null };
    localStorage.setItem(`${KEY}.unreadable`, saved);
  } catch {
    // Storage can be turned off. The app still works, without saving.
  }
  return {
    file: null,
    problem: "The plan saved in this browser could not be read.",
  };
}

/** Returns false when the browser refuses to save. */
export function save(file: PlanFile): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(file));
    return true;
  } catch {
    return false;
  }
}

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

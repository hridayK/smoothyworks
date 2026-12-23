import { appendFile } from "node:fs/promises";
import { resolve } from "node:path";
import { asMarkdown, asText, checkRepository } from "@planner/server/check";
import { git } from "./repository.ts";

export type CheckCommand = {
  report?: string[];
  trust?: string;
  summary?: string;
  codeAt?: string;
};

// trace.CHECK.1
/** Prints what the check found. True means that nothing has to be fixed. */
export async function check(folder: string, options: CheckCommand) {
  const root = await git(resolve(folder), "rev-parse", "--show-toplevel");
  if (!root) throw new Error(`${resolve(folder)} is not in a Git repository.`);
  const result = await checkRepository(root, {
    ...(options.report && { reports: options.report.map((at) => resolve(at)) }),
    ...(options.trust && { trust: options.trust }),
  });
  for (const line of asText(result)) console.log(line);
  if (options.summary) {
    await appendFile(
      options.summary,
      asMarkdown(result, options.codeAt ?? null),
    );
  }
  return !result.findings.some(({ level }) => level === "error");
}

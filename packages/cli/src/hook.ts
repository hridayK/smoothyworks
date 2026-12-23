import type { EditAnswer } from "@planner/schema";
import { PRODUCT_NAME } from "@planner/schema/product";
import { dataFolder, findRunning } from "@planner/server";
import { findPlace, findRepository, PROJECT_FILE } from "./repository.ts";

type ToolCall = {
  cwd?: string;
  tool_input?: { file_path?: string; notebook_path?: string };
};

const decide = (permissionDecision: "deny" | "ask", reason: string) => ({
  hookSpecificOutput: {
    hookEventName: "PreToolUse",
    permissionDecision,
    permissionDecisionReason: reason,
  },
});

// agent.HOOK.1
/**
 * Decides on an edit that Claude Code is about to make. Null means there is no
 * objection. It never says "allow", because that would skip the questions
 * Claude Code asks on its own. When it cannot know, the person decides.
 */
export async function preEdit(input: string) {
  const ask = (why: string) =>
    decide(
      "ask",
      `${why} So it is not known whether this edit has an approved plan. Allow it anyway?`,
    );
  try {
    const { tool_input, cwd }: ToolCall = JSON.parse(input);
    const path = tool_input?.file_path ?? tool_input?.notebook_path ?? cwd;
    if (!path) return ask("The edit names no file.");
    const repository = await findRepository(path);
    if (!repository) return null; // Not in a repository that uses the planner.
    const { branch, commit } = await findPlace(repository.root);
    if (!branch) return ask("No Git branch is checked out.");
    const running = await findRunning(dataFolder());
    if (!running) {
      return ask(
        `${PRODUCT_NAME} is not running. Start it with "${PRODUCT_NAME} start".`,
      );
    }
    const { projectId } = repository;
    const query = new URLSearchParams({ projectId, branch, commit });
    const response = await fetch(`${running.url}/api/local/may-edit?${query}`, {
      headers: { "x-planner-secret": running.secret },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return ask(`${PRODUCT_NAME} could not answer.`);
    const { allowed, reason } = (await response.json()) as EditAnswer;
    return allowed ? null : decide("deny", reason);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return ask(why.startsWith(PROJECT_FILE) ? why : `It failed: ${why}.`);
  }
}

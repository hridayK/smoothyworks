import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { MAX_PROPOSED_NODES } from "../packages/schema/src/index.ts";

const read = (path: string) =>
  readFileSync(new URL(`../packages/${path}`, import.meta.url), "utf8");
const skill = read("cli/skills/visual-plan/SKILL.md");
const tools = [...read("server/src/mcp.ts").matchAll(/Tool\(\s*"(\w+)"/g)].map(
  (match) => match[1] ?? "",
);

test("agent.SKILL.1: the skill names every tool, and asks first only for a patch", () => {
  expect(tools.length).toBeGreaterThan(8);
  const allowed = [...skill.matchAll(/mcp__planner__(\w+)/g)].map(
    (match) => match[1],
  );
  expect(allowed.sort()).toEqual(
    tools.filter((tool) => tool !== "declare_patch").sort(),
  );
  for (const tool of tools) expect(skill).toContain(`\`${tool}\``);
});

test("agent.SKILL.2: the skill has the size rules that the server enforces", () => {
  expect(skill).toContain(`at most ${MAX_PROPOSED_NODES} nodes`);
  expect(skill).toContain(
    "A new API, table, queue or permission always needs a plan",
  );
});

test("agent.SKILL.3: changes can be asked for in the chat, but approval cannot", () => {
  const text = skill.replace(/\s+/g, " ");
  expect(text).toContain(
    "request in the chat is enough to send a new revision",
  );
  expect(text).toContain("Only approving has to happen there");
});

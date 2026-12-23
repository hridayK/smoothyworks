import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function rules(markdown: string): string {
  const section = markdown.split("## Rules for Claude Code\n")[1] ?? "";
  return (section.split("\n## ")[0] ?? "").trim();
}

test("setup.REPO.2: the license, notice and readme exist", () => {
  expect(read("LICENSE")).toContain("Apache License");
  expect(read("NOTICE")).toContain("Apache License, Version 2.0");
  expect(read("README.md")).toContain("## Development");
});

test("setup.REPO.2: CLAUDE.md points to the plan and has the rules", () => {
  const claude = read("CLAUDE.md");
  expect(claude).toContain("`BUILD_PLAN.md`");
  expect(rules(claude)).not.toBe("");
});

// The plan is kept out of Git, so this comparison only runs where it exists.
test.skipIf(!existsSync(new URL("../BUILD_PLAN.md", import.meta.url)))(
  "setup.REPO.2: the rules in CLAUDE.md match the plan",
  () => {
    expect(rules(read("CLAUDE.md"))).toBe(rules(read("BUILD_PLAN.md")));
  },
);

test("setup.CI.1: pull requests run the full check", () => {
  const workflow = read(".github/workflows/check.yml");
  expect(workflow).toMatch(/^ {2}pull_request:/m);
  expect(workflow).toMatch(/^ {6}- run: pnpm check$/m);
});

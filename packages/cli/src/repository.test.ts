import { execFile } from "node:child_process";
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { EditAnswer } from "@planner/schema";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { check } from "./check.ts";
import { preEdit } from "./hook.ts";
import { init } from "./init.ts";

const run = promisify(execFile);
const PROJECT = "11111111-2222-4333-8444-555555555555";
let folder: string;
let repo: string;
let server: Server | undefined;
let asked: URL[];

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), "planner-repo-")));
  repo = join(folder, "shop");
  await run("git", ["init", "-q", "-b", "main", repo]);
  vi.stubEnv("PLANNER_DATA_DIR", join(folder, "data"));
  vi.stubEnv("PLANNER_TOKEN", "");
  asked = [];
});
afterEach(async () => {
  vi.unstubAllEnvs();
  const open = server;
  server = undefined;
  if (open) await new Promise((resolve) => open.close(resolve));
  await rm(folder, { recursive: true, force: true, maxRetries: 5 });
});

/** Stands in for the running server. The real one is tested in its package. */
async function serve(
  edit: EditAnswer,
  projects: { id: string; name: string }[] = [],
) {
  server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "", "http://127.0.0.1");
    asked.push(url);
    let answer: unknown = { name: "planner" };
    if (url.pathname.endsWith("/may-edit")) answer = edit;
    if (url.pathname.endsWith("/projects")) {
      answer = projects;
      if (request.method === "POST") {
        let body = "";
        for await (const part of request) body += part;
        answer = { id: PROJECT, ...JSON.parse(body) };
        projects.push(answer as (typeof projects)[number]);
      }
    }
    response.end(JSON.stringify(answer));
  });
  await new Promise<void>((resolve) => {
    server?.listen(0, "127.0.0.1", resolve);
  });
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await mkdir(join(folder, "data"), { recursive: true });
  await writeFile(
    join(folder, "data", "running.json"),
    JSON.stringify({ pid: process.pid, url, canvas: url, secret: "s" }),
  );
  return url;
}

const connect = () =>
  writeFile(join(repo, "planner.json"), JSON.stringify({ project: PROJECT }));
/** Asks about an edit, and returns the decision and its reason. */
async function edit(file = join(repo, "src", "new", "file.ts")) {
  const answer = await preEdit(
    JSON.stringify({ cwd: repo, tool_input: { file_path: file } }),
  );
  const output = answer?.hookSpecificOutput;
  return output
    ? [output.permissionDecision, output.permissionDecisionReason]
    : null;
}

test("agent.HOOK.1: an approved plan or a patch raises no objection", async () => {
  await connect();
  await serve({ allowed: true, reason: "" });
  expect(await edit()).toBeNull();
  const query = Object.fromEntries(asked.at(-1)?.searchParams ?? []);
  expect(query).toEqual({ projectId: PROJECT, branch: "main", commit: "none" });
});

test("agent.HOOK.1: without an approved plan the edit is denied with what to do", async () => {
  await connect();
  await serve({ allowed: false, reason: "Call start_plan." });
  expect(await edit()).toEqual(["deny", "Call start_plan."]);
});

test("agent.HOOK.1: the person decides when the server is off", async () => {
  await connect();
  const [decision, reason] = (await edit()) ?? [];
  expect(decision).toBe("ask");
  expect(reason).toContain('Start it with "planner start"');
});

test("agent.HOOK.1: the person decides when the answer cannot be known", async () => {
  await serve({ allowed: true, reason: "" });
  expect((await preEdit("not json"))?.hookSpecificOutput).toMatchObject({
    permissionDecision: "ask",
  });
  await writeFile(join(repo, "planner.json"), "{}");
  expect((await edit())?.[0]).toBe("ask");
});

test("agent.HOOK.1: files outside a connected repository are left alone", async () => {
  await serve({ allowed: false, reason: "" });
  expect(await edit()).toBeNull();
  await connect();
  expect(await edit(join(folder, "elsewhere.ts"))).toBeNull();
  expect(asked).toEqual([]);
});

const files = [
  "planner.json",
  ".mcp.json",
  ".claude/settings.local.json",
  ".claude/skills/visual-plan/SKILL.md",
];
const readAll = () =>
  Promise.all(files.map((file) => readFile(join(repo, file), "utf8")));

test("agent.INIT.1: a second run changes nothing", async () => {
  const url = await serve({ allowed: true, reason: "" });
  const said = await init(repo);
  expect(said.filter((line) => line.startsWith("Added"))).toHaveLength(4);
  const first = await readAll();
  expect(JSON.parse(first[0] ?? "")).toEqual({ project: PROJECT });
  expect(JSON.parse(first[1] ?? "")).toEqual({
    mcpServers: {
      planner: {
        type: "http",
        url: `${url}/mcp`,
        headers: { Authorization: `Bearer \${PLANNER_TOKEN}` },
      },
    },
  });
  const again = await init(join(repo, ".claude"));
  expect(again.filter((line) => line.startsWith("Kept"))).toHaveLength(4);
  expect(await readAll()).toEqual(first);
});

test("agent.INIT.1: settings that are already there stay", async () => {
  await serve({ allowed: true, reason: "" });
  const other = { matcher: "Bash", hooks: [{ type: "command", command: "x" }] };
  await mkdir(join(repo, ".claude", "skills", "visual-plan"), {
    recursive: true,
  });
  await writeFile(
    join(repo, ".claude", "settings.local.json"),
    JSON.stringify({ model: "m", hooks: { PreToolUse: [other], Stop: [] } }),
  );
  await writeFile(
    join(repo, ".mcp.json"),
    '{\n\t"mcpServers": {\n\t\t"mine": { "command": "x" }\n\t}\n}\n',
  );
  await writeFile(join(repo, ...(files[3] ?? "").split("/")), "My own skill.");
  const said = (await init(repo)).join("\n");
  const [, mcp = "", settings = "", skill] = await readAll();
  expect(JSON.parse(mcp).mcpServers.mine).toEqual({ command: "x" });
  expect(JSON.parse(mcp).mcpServers.planner.type).toBe("http");
  expect(mcp).toContain('\n\t"mcpServers"');
  expect(JSON.parse(settings)).toMatchObject({
    model: "m",
    hooks: { Stop: [] },
  });
  expect(JSON.parse(settings).hooks.PreToolUse).toEqual([
    other,
    expect.objectContaining({ matcher: "Edit|Write|NotebookEdit" }),
  ]);
  expect(skill).toBe("My own skill.");
  expect(said).toContain("differs from the one");
  expect(said).toContain("PLANNER_TOKEN is not set");
});

test("agent.INIT.1: a file it cannot read stops everything", async () => {
  await serve({ allowed: true, reason: "" });
  await writeFile(join(repo, ".mcp.json"), "{ // a comment\n}");
  await expect(init(repo)).rejects.toThrow(".mcp.json is not valid JSON");
  expect(asked.some((url) => url.pathname.endsWith("/projects"))).toBe(false);
  await expect(readAll()).rejects.toThrow("ENOENT");
  await expect(init(folder)).rejects.toThrow("not in a Git repository");
});

test("agent.INIT.1: an existing project is used only when it is named", async () => {
  const id = "99999999-2222-4333-8444-555555555555";
  await serve({ allowed: true, reason: "" }, [{ id, name: "Shop" }]);
  await expect(init(repo)).rejects.toThrow('add --project "shop"');
  await expect(init(repo, "nothing")).rejects.toThrow("no project called");
  await init(repo, "shop");
  expect(JSON.parse((await readAll())[0] ?? "")).toEqual({ project: id });
});

test("trace.EXPORT.1: init says where approved plans are saved", async () => {
  await serve({ allowed: true, reason: "" });
  await init(repo);
  expect(asked.map((url) => url.pathname)).toContain(
    `/api/local/projects/${PROJECT}/folder`,
  );
});

test("trace.CHECK.1: the check runs without a server", async () => {
  const said = vi.spyOn(console, "log").mockImplementation(() => {});
  const summary = join(folder, "summary.md");
  expect(await check(repo, { summary })).toBe(true);
  expect(said.mock.calls.join()).toContain("nothing to check");
  expect(await readFile(summary, "utf8")).toContain("There are no plans yet.");
  await mkdir(join(repo, ".plans"));
  await writeFile(join(repo, ".plans", "pay.yaml"), "nothing");
  expect(await check(join(repo, ".plans"), {})).toBe(false);
  await expect(check(folder, {})).rejects.toThrow("not in a Git repository");
  expect(asked).toEqual([]);
  said.mockRestore();
});

test("agent.INIT.1: a clone registers its project on this computer", async () => {
  const projects: { id: string; name: string }[] = [];
  await serve({ allowed: true, reason: "" }, projects);
  await connect();
  await init(repo);
  expect(projects).toEqual([{ id: PROJECT, name: "shop" }]);
});

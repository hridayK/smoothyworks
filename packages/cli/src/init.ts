import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PRODUCT_NAME } from "@planner/schema/product";
import { DEFAULT_PORT, dataFolder, findRunning } from "@planner/server";
import { ask } from "./local.ts";
import { git, PROJECT_FILE, projectIn, readIfThere } from "./repository.ts";

type Project = { id: string; name: string };
type Json = Record<string, unknown>;
type HookGroup = { hooks?: { args?: string[] }[] };

const SKILL = "visual-plan/SKILL.md";
const TOKEN = `${PRODUCT_NAME.toUpperCase()}_TOKEN`;
const bin = fileURLToPath(new URL("./bin.ts", import.meta.url));

/** Says whether an object from someone else's file can be added to. */
function part(owner: Json, key: string, file: string): Json {
  const value = owner[key] ?? {};
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(
      `"${key}" in ${file} is not an object. Nothing was changed.`,
    );
  }
  return value as Json;
}

/** Changes a JSON file and leaves everything else in it as it was. */
function editJson(
  text: string | null,
  file: string,
  edit: (json: Json) => Json,
) {
  let json: Json;
  try {
    json = part({ file: JSON.parse(text ?? "{}") }, "file", file);
  } catch {
    throw new Error(`${file} is not valid JSON. Nothing was changed.`);
  }
  const next = edit(json);
  if (JSON.stringify(next) === JSON.stringify(json)) return text;
  const indent = text?.match(/^[ \t]+(?=")/m)?.[0] ?? "  ";
  return `${JSON.stringify(next, null, indent)}\n`;
}

/** Adds the server, unless there is already one with this name. */
const withServer = (file: string, url: string) => (json: Json) => {
  const servers = part(json, "mcpServers", file);
  if (servers[PRODUCT_NAME]) return json;
  const server = {
    type: "http",
    url: `${url}/mcp`,
    headers: { Authorization: `Bearer \${${TOKEN}}` },
  };
  return { ...json, mcpServers: { ...servers, [PRODUCT_NAME]: server } };
};

/** Adds the hook, or corrects it when this program was moved. */
const withHook = (file: string) => (json: Json) => {
  const hooks = part(json, "hooks", file);
  const groups = (hooks.PreToolUse ?? []) as HookGroup[];
  if (!Array.isArray(groups)) {
    throw new Error(
      `"PreToolUse" in ${file} is not a list. Nothing was changed.`,
    );
  }
  const group = {
    matcher: "Edit|Write|NotebookEdit",
    hooks: [
      {
        type: "command",
        command: process.execPath,
        args: [bin, "hook", "pre-edit"],
        timeout: 30,
        // Without this, an edit goes through when the check cannot start.
        onFailure: "block",
      },
    ],
  };
  const isOurs = ({ hooks = [] }: HookGroup) =>
    hooks.some(({ args = [] }) => args.slice(-2).join(" ") === "hook pre-edit");
  const at = groups.findIndex(isOurs);
  const PreToolUse =
    at < 0 ? [...groups, group] : groups.with(at, group as HookGroup);
  return { ...json, hooks: { ...hooks, PreToolUse } };
};

/** Finds the project of a repository, or makes one. */
async function findProject(
  known: string | null,
  folder: string,
  wanted?: string,
) {
  if (known && !(await findRunning(dataFolder()))) return known;
  const { answer: projects } = await ask<Project[]>("GET", "/projects");
  const create = async (name: string, id?: string) =>
    (await ask<Project>("POST", "/projects", { name, ...(id && { id }) }))
      .answer.id;
  const name = basename(folder);
  if (known) {
    const there = projects.some(({ id }) => id === known);
    return there ? known : create(name, known);
  }
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const found = projects.filter(
    (project) =>
      same(project.name, wanted ?? name) || (wanted && project.id === wanted),
  );
  if (!wanted) {
    if (found.length === 0) return create(name);
    throw new Error(
      `There is already a project called "${name}". To use it, add --project "${name}". To make a new one, rename that project first.`,
    );
  }
  if (found.length === 1 && found[0]) return found[0].id;
  throw new Error(
    found.length === 0
      ? `There is no project called "${wanted}".`
      : `Several projects are called "${wanted}". Use an ID: ${found.map(({ id }) => id).join(", ")}`,
  );
}

// agent.INIT.1
/**
 * Connects a repository to the planner and to Claude Code. Reads every file
 * before it writes any, so a file it cannot read leaves nothing half done.
 */
export async function init(place: string, wanted?: string): Promise<string[]> {
  const top = await git(resolve(place), "rev-parse", "--show-toplevel");
  if (!top) throw new Error(`${resolve(place)} is not in a Git repository.`);
  const root = resolve(top);
  const skill = `.claude/skills/${SKILL}`;
  const settings = ".claude/settings.local.json";
  const files = [PROJECT_FILE, ".mcp.json", settings, skill];
  const [project, mcp, hook, ownSkill] = await Promise.all(
    files.map((file) => readIfThere(join(root, file))),
  );
  const newSkill = await readIfThere(
    fileURLToPath(new URL(`../skills/${SKILL}`, import.meta.url)),
  );
  const running = await findRunning(dataFolder());
  const url = running?.url ?? `http://127.0.0.1:${DEFAULT_PORT}`;

  const nextMcp = editJson(
    mcp ?? null,
    ".mcp.json",
    withServer(".mcp.json", url),
  );
  const nextHook = editJson(hook ?? null, settings, withHook(settings));
  const id = await findProject(
    project ? projectIn(project) : null,
    root,
    wanted,
  );

  // Approved plans are saved there from now on.
  if (running) await ask("PUT", `/projects/${id}/folder`, { folder: root });

  const next: [string, string | null | undefined, string | null][] = [
    [
      PROJECT_FILE,
      project,
      project ?? `${JSON.stringify({ project: id }, null, 2)}\n`,
    ],
    [".mcp.json", mcp, nextMcp],
    [settings, hook, nextHook],
    [skill, ownSkill, ownSkill ?? newSkill],
  ];
  const said: string[] = [];
  for (const [file, before, after] of next) {
    if (after === null || after === before) {
      said.push(`Kept     ${file}`);
      continue;
    }
    await mkdir(dirname(join(root, file)), { recursive: true });
    await writeFile(join(root, file), after);
    said.push(`${before == null ? "Added  " : "Changed"}  ${file}`);
  }

  const plain = (text: string | null | undefined) =>
    text?.replaceAll("\r\n", "\n");
  if (ownSkill && plain(ownSkill) !== plain(newSkill)) {
    said.push(
      "",
      `Your ${skill} differs from the one that comes with ${PRODUCT_NAME}. To get the new one, delete yours and run this again.`,
    );
  }
  if ((await git(root, "check-ignore", settings)) === null) {
    said.push(
      "",
      `Add ${settings} to .gitignore. It holds paths that are only right on this computer.`,
    );
  }
  if (!running) {
    said.push(
      "",
      `Run this again while ${PRODUCT_NAME} is running, so approved plans can be saved here.`,
    );
  }
  if (!process.env[TOKEN]) {
    said.push(
      "",
      `${TOKEN} is not set, so Claude Code cannot sign in yet. Make a token with: ${PRODUCT_NAME} token create "Claude Code"`,
      process.platform === "win32"
        ? `Then run: setx ${TOKEN} "<the token>", and open a new terminal.`
        : `Then add to your shell profile: export ${TOKEN}="<the token>", and open a new terminal.`,
    );
  }
  return said;
}

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type FullConfig, request } from "@playwright/test";
import { dataFolder, storageState } from "./places.ts";

/** Asks the test server for something, as the command line does. */
async function askLocally(
  baseURL: string,
  path: string,
  body?: object,
  method = "POST",
) {
  const file = await readFile(join(dataFolder, "running.json"), "utf8");
  const response = await fetch(`${baseURL}/api/local${path}`, {
    method,
    headers: {
      "x-planner-secret": JSON.parse(file).secret,
      "content-type": "application/json",
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  return JSON.parse(await response.text());
}

export async function newToken(baseURL: string): Promise<string> {
  return (await askLocally(baseURL, "/sign-in-link")).token;
}

/** Tells the server where a repository is, as "planner init" does. */
export const connectFolder = (
  baseURL: string,
  projectId: string,
  folder: string,
) => askLocally(baseURL, `/projects/${projectId}/folder`, { folder }, "PUT");

/** Calls an MCP tool as a new agent called "Claude Code". */
export async function callTool(baseURL: string, name: string, input: object) {
  const { token } = await askLocally(baseURL, "/tokens", {
    name: "Claude Code",
  });
  const response = await fetch(`${baseURL}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: input },
    }),
  });
  const text = await response.text();
  if (!response.ok || text.includes('"isError":true')) throw new Error(text);
}

/** Signs in once, so every test starts signed in. */
export default async function signIn(config: FullConfig) {
  const baseURL = config.projects[0]?.use.baseURL ?? "";
  const context = await request.newContext({ baseURL });
  const token = await newToken(baseURL);
  const response = await context.post("/api/sign-in", { data: { token } });
  if (!response.ok()) throw new Error("The tests could not sign in.");
  await context.storageState({ path: storageState });
  await context.dispose();
}

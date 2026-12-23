import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { type FullConfig, request } from "@playwright/test";
import { dataFolder, storageState } from "./places.ts";

/** Asks the test server for a link, as the command line does. */
export async function newToken(baseURL: string): Promise<string> {
  const file = await readFile(join(dataFolder, "running.json"), "utf8");
  const response = await fetch(`${baseURL}/api/local/sign-in-link`, {
    method: "POST",
    headers: { "x-planner-secret": JSON.parse(file).secret },
  });
  return JSON.parse(await response.text()).token;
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

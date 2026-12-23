import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { start } from "./start.ts";

let folder: string;
const running: { close: () => Promise<void> }[] = [];
// One folder for every test, because making a database takes seconds.
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "planner-start-"));
});
afterEach(async () => {
  for (const server of running.splice(0)) await server.close();
});
afterAll(() => rm(folder, { recursive: true, force: true }));

async function run(webFolder?: string) {
  const server = await start({
    folder: join(folder, "data"),
    port: 0,
    ...(webFolder && { webFolder }),
  });
  running.push(server);
  return server;
}

test("server.START.1: the server cannot be reached from another device", async () => {
  const { url } = await run();
  expect((await fetch(`${url}/api/health`)).ok).toBe(true);
  const outside = Object.values(networkInterfaces())
    .flat()
    .filter((at) => at && !at.internal && at.family === "IPv4");
  const reached = await Promise.all(
    outside.map(async (at) => {
      const other = url.replace("127.0.0.1", at?.address ?? "");
      const signal = AbortSignal.timeout(2000);
      return fetch(`${other}/api/health`, { signal }).then(
        () => other,
        () => null,
      );
    }),
  );
  expect(reached.filter(Boolean)).toEqual([]);
});

test("server.START.1: a second start says where the first one is running", async () => {
  const first = await run();
  await expect(run()).rejects.toThrow(`already running at ${first.url}`);
  await first.close();
  await run();
});

test("server.START.1: it starts again after a crash", async () => {
  await (await run()).close();
  const left = { pid: 2 ** 30, url: "http://127.0.0.1:9" };
  await writeFile(join(folder, "data", "running.json"), JSON.stringify(left));
  await run();
});

test("server.START.1: the canvas is served with the API", async () => {
  await writeFile(join(folder, "index.html"), "<p>canvas</p>");
  const { url } = await run(folder);
  for (const path of ["/", "/plans/some-id", "/sign-in"]) {
    expect(await (await fetch(url + path)).text()).toBe("<p>canvas</p>");
  }
  expect((await fetch(`${url}/api/nothing`)).status).toBe(401);
});

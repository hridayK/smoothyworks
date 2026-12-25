import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { networkInterfaces, tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { findRunning } from "./lock.ts";
import { isPrivate, networkAddress } from "./network.ts";
import { SignInLinks } from "./signIn.ts";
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

async function run(webFolder?: string, network?: string) {
  const server = await start({
    folder: join(folder, "data"),
    port: 0,
    ...(webFolder && { webFolder }),
    ...(network && { network }),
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

test("server.LAN.1: another device can sign in once and review, but not act as this computer", async () => {
  // Stands in for a network address, and needs no opening in a firewall.
  const { url, network = "" } = await run(undefined, "127.0.0.2");
  expect(network).toBe(url.replace("127.0.0.1", "127.0.0.2"));
  const running = await findRunning(join(folder, "data"));
  expect(running).toMatchObject({ url, network });
  const local = { "x-planner-secret": running?.secret ?? "" };
  const post = (path: string, headers: Record<string, string>, body = {}) =>
    fetch(path, { method: "POST", headers, body: JSON.stringify(body) });

  const link = await post(`${url}/api/local/sign-in-link?for=phone`, local);
  const { token } = (await link.json()) as { token: string };
  expect(token).toMatch(/^[2-9a-z]{10}$/);
  expect((await fetch(`${network}/api/projects`)).status).toBe(401);
  const signedIn = await post(`${network}/api/sign-in`, {}, { token });
  const cookie = signedIn.headers.get("set-cookie")?.split(";")[0] ?? "";
  expect((await post(`${network}/api/sign-in`, {}, { token })).status).toBe(
    401,
  );
  const mine = { headers: { cookie } };
  expect((await fetch(`${network}/api/projects`, mine)).status).toBe(200);
  expect(
    (await post(`${network}/api/projects`, { cookie }, { name: "P" })).ok,
  ).toBe(true);

  // Even with the right secrets, and however the address is written.
  for (const path of [
    "/api/local/tokens",
    "/api/%6cocal/tokens",
    "/api/tokens",
    "/mcp",
  ]) {
    const answer = await post(
      network + path,
      { ...local, cookie },
      { name: "X" },
    );
    expect([path, answer.status]).toEqual([path, 403]);
  }
  const foreign = { cookie, origin: "http://evil.test" };
  expect(
    (await post(`${network}/api/projects`, foreign, { name: "P" })).status,
  ).toBe(403);
});

test("server.LAN.1: only a private address of this computer can be opened", async () => {
  expect(["10.1.2.3", "172.20.0.1", "192.168.1.5"].every(isPrivate)).toBe(true);
  expect(["8.8.8.8", "172.32.0.1", "0.0.0.0"].some(isPrivate)).toBe(false);
  for (const address of ["0.0.0.0", "8.8.8.8", "127.0.0.1", "name"]) {
    await expect(networkAddress(address)).rejects.toThrow("is not a private");
  }
});

test("server.LAN.1: a link for a phone stops working after ten minutes", () => {
  vi.useFakeTimers();
  try {
    const links = new SignInLinks();
    const [early, late] = [links.createShort(), links.createShort()];
    const normal = links.create();
    vi.advanceTimersByTime(9 * 60 * 1000);
    expect(links.use(early)).toBe(true);
    vi.advanceTimersByTime(2 * 60 * 1000);
    expect(links.use(late)).toBe(false);
    expect(links.use(normal)).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});

import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createAdaptorServer } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app.ts";
import { openDatabase } from "./database.ts";
import { claim } from "./lock.ts";
import { localPerson } from "./projects.ts";

/** Only this computer can reach this address. */
const HOST = "127.0.0.1";
export const DEFAULT_PORT = 4317;

export type StartOptions = {
  folder: string;
  port: number;
  /** The built canvas. Without it, only the API is served. */
  webFolder?: string;
};

// server.START.1
/** Runs the server and the canvas until it is closed. */
export async function start({ folder, port, webFolder }: StartOptions) {
  const lock = await claim(folder);
  const undo: (() => Promise<unknown>)[] = [lock.release];
  const close = async () => {
    for (const step of undo.splice(0).reverse()) await step();
  };
  try {
    const { db, close: closeDatabase } = await openDatabase(folder);
    undo.push(closeDatabase);
    const person = await localPerson(db);
    const app = createApp(db, { kind: "person", id: person.id });
    if (webFolder) {
      app.use("*", serveStatic({ root: webFolder }));
      const page = serveStatic({ path: join(webFolder, "index.html") });
      app.get("/plans/:id", page);
    }
    const server = createAdaptorServer({ fetch: app.fetch });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, HOST, resolve);
    });
    undo.push(
      () =>
        new Promise((resolve) => {
          server.close(resolve);
          if ("closeAllConnections" in server) server.closeAllConnections();
        }),
    );
    const url = `http://${HOST}:${(server.address() as AddressInfo).port}`;
    await lock.announce(url);
    return { url, close };
  } catch (error) {
    await close();
    throw error;
  }
}

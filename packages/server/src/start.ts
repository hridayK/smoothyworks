import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { createAdaptorServer } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app.ts";
import { openDatabase } from "./database.ts";
import { claim } from "./lock.ts";
import { localPerson } from "./projects.ts";
import { newSecret } from "./secrets.ts";
import { openSigner } from "./signing.ts";

/** Only this computer can reach this address. */
const HOST = "127.0.0.1";
export const DEFAULT_PORT = 4317;

export type StartOptions = {
  folder: string;
  port: number;
  /** The built canvas. Without it, only the API is served. */
  webFolder?: string;
  /** Another address that shows the canvas, used while developing. */
  canvasHost?: string;
};

// server.START.1
/** Runs the server and the canvas until it is closed. */
export async function start({
  folder,
  port,
  webFolder,
  canvasHost,
}: StartOptions) {
  const lock = await claim(folder);
  const undo: (() => Promise<unknown>)[] = [lock.release];
  const close = async () => {
    for (const step of undo.splice(0).reverse()) await step();
  };
  try {
    const { db, close: closeDatabase } = await openDatabase(folder);
    undo.push(closeDatabase);
    const person = await localPerson(db);
    const signer = await openSigner(db, person.id, folder);
    const secret = newSecret();
    const hosts: string[] = canvasHost ? [canvasHost] : [];
    const app = createApp({
      db,
      personId: person.id,
      hosts: () => hosts,
      secret,
      signer,
    });
    if (webFolder) {
      app.use("*", serveStatic({ root: webFolder }));
      const page = serveStatic({ path: join(webFolder, "index.html") });
      app.get("/plans/:id", page);
      app.get("/sign-in", page);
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
    const { port: used } = server.address() as AddressInfo;
    hosts.push(`${HOST}:${used}`, `localhost:${used}`);
    const url = `http://${HOST}:${used}`;
    const canvas = canvasHost ? `http://${canvasHost}` : url;
    await lock.announce({ url, canvas, secret });
    return { url, close };
  } catch (error) {
    await close();
    throw error;
  }
}

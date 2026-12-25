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

type Answer = Parameters<typeof createAdaptorServer>[0]["fetch"];

/** Only this computer can reach this address. */
const HOST = "127.0.0.1";

export type StartOptions = {
  folder: string;
  port: number;
  /** The built canvas. Without it, only the API is served. */
  webFolder?: string;
  /** Another address that shows the canvas, used while developing. */
  canvasHost?: string;
  /** The address of this computer that other devices may use. */
  network?: string;
};

// server.START.1
/** Runs the server and the canvas until it is closed. */
export async function start({
  folder,
  port,
  webFolder,
  canvasHost,
  network,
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
    const listen = async (fetch: Answer, host: string, at: number) => {
      const server = createAdaptorServer({ fetch });
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(at, host, resolve);
      });
      undo.push(
        () =>
          new Promise((resolve) => {
            server.close(resolve);
            if ("closeAllConnections" in server) server.closeAllConnections();
          }),
      );
      return (server.address() as AddressInfo).port;
    };
    const used = await listen(app.fetch, HOST, port);
    hosts.push(`${HOST}:${used}`, `localhost:${used}`);
    const url = `http://${HOST}:${used}`;
    const canvas = canvasHost ? `http://${canvasHost}` : url;
    // server.LAN.1
    // A second listener, so the app knows which requests are from the network.
    if (network) {
      hosts.push(`${network}:${used}`);
      await listen(
        (request, env) => app.fetch(request, { ...env, fromNetwork: true }),
        network,
        used,
      );
    }
    const away = network && { network: `http://${network}:${used}` };
    await lock.announce({ url, canvas, secret, ...away });
    return { url, close, ...away };
  } catch (error) {
    await close();
    throw error;
  }
}

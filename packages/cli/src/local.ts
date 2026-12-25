import { PRODUCT_NAME, signInPath } from "@planner/schema/product";
import { dataFolder, findRunning, type Running } from "@planner/server";

/** Asks the running server, which is the only one that can use the data. */
export async function ask<T>(
  method: "GET" | "POST" | "PUT",
  path: string,
  body?: unknown,
): Promise<{ answer: T; running: Running }> {
  const running = await findRunning(dataFolder());
  if (!running) {
    throw new Error(
      `${PRODUCT_NAME} is not running. Run "${PRODUCT_NAME} start" first.`,
    );
  }
  const response = await fetch(`${running.url}/api/local${path}`, {
    method,
    headers: {
      "x-planner-secret": running.secret,
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const answer = JSON.parse(await response.text());
  if (!response.ok) throw new Error(answer.message);
  return { answer, running };
}

/** A new link that signs a browser in once. */
export async function signInLink(): Promise<string> {
  const { answer, running } = await ask<{ token: string }>(
    "POST",
    "/sign-in-link",
  );
  return running.canvas + signInPath(answer.token);
}

// server.LAN.1
/** The same for another device, or null when the network is closed. */
export async function phoneLink(): Promise<string | null> {
  const running = await findRunning(dataFolder());
  if (!running?.network) return null;
  const { answer } = await ask<{ token: string }>(
    "POST",
    "/sign-in-link?for=phone",
  );
  return running.network + signInPath(answer.token);
}

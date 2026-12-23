#!/usr/bin/env node
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { type AgentToken, PRODUCT_NAME } from "@planner/schema";
import { AlreadyRunning, DEFAULT_PORT, dataFolder } from "@planner/server";
import { Command, InvalidArgumentError } from "commander";
import { ask, signInLink } from "./local.ts";

const webFolder = fileURLToPath(new URL("../../web/dist", import.meta.url));

function toPort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new InvalidArgumentError("Use a number from 0 to 65535.");
  }
  return port;
}

const program = new Command(PRODUCT_NAME).description(
  "A visual planner for coding agents.",
);

async function printLink() {
  console.log("\nOpen this link to sign in. It works once:");
  console.log(`  ${await signInLink()}\n`);
}

// server.START.1, auth.PERSON.1
program
  .command("start")
  .description("Run the server and the canvas on this computer.")
  .option("-p, --port <number>", "the port to use", toPort, DEFAULT_PORT)
  .option(
    "--canvas-at <host>",
    "the canvas is served at this address instead, while developing",
  )
  .action(async (options: { port: number; canvasAt?: string }) => {
    if (!options.canvasAt && !existsSync(webFolder)) {
      program.error('The canvas is not built yet. Run "pnpm build" first.');
    }
    try {
      const { start } = await import("@planner/server/start");
      const server = await start({
        folder: dataFolder(),
        port: options.port,
        ...(options.canvasAt
          ? { canvasHost: options.canvasAt }
          : { webFolder }),
      });
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.once(signal, async () => {
          await server.close();
          process.exit(0);
        });
      }
      console.log(`${PRODUCT_NAME} is running at ${server.url}`);
      await printLink();
      console.log("Press Ctrl+C to stop.");
    } catch (error) {
      if (error instanceof AlreadyRunning) {
        console.log(error.message);
        return printLink();
      }
      if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
        program.error(
          `Port ${options.port} is used by another program. Choose another with --port.`,
        );
      }
      throw error;
    }
  });

// auth.AGENT.1
const token = program
  .command("token")
  .description(
    "Manage the tokens that agents use. The server must be running.",
  );

token
  .command("create <name>")
  .description("Make a token. It is shown only once.")
  .action(async (name: string) => {
    const { answer } = await ask<{ token: string }>("POST", "/tokens", {
      name,
    });
    console.log(answer.token);
    console.error(
      `This is the only time the token for "${name}" is shown. Keep it in the ${PRODUCT_NAME.toUpperCase()}_TOKEN environment variable, not in a file you commit.`,
    );
  });

token
  .command("list")
  .description("Show every token by name and ID.")
  .action(async () => {
    const { answer } = await ask<AgentToken[]>("GET", "/tokens");
    if (answer.length === 0) console.log("No tokens yet.");
    for (const { id, name, createdAt, revokedAt } of answer) {
      const state = revokedAt
        ? `revoked ${revokedAt.slice(0, 10)}`
        : `active since ${createdAt.slice(0, 10)}`;
      console.log(`${id}  ${name}  (${state})`);
    }
  });

token
  .command("revoke <id>")
  .description("Stop a token from working, at once.")
  .action(async (id: string) => {
    await ask("POST", `/tokens/${encodeURIComponent(id)}/revoke`);
    console.log("Revoked.");
  });

try {
  await program.parseAsync();
} catch (error) {
  program.error(error instanceof Error ? error.message : String(error));
}

#!/usr/bin/env node
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PRODUCT_NAME } from "@planner/schema";
import {
  AlreadyRunning,
  DEFAULT_PORT,
  dataFolder,
  start,
} from "@planner/server";
import { Command, InvalidArgumentError } from "commander";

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

// server.START.1
program
  .command("start")
  .description("Run the server and the canvas on this computer.")
  .option("-p, --port <number>", "the port to use", toPort, DEFAULT_PORT)
  .option("--api-only", "do not serve the canvas")
  .action(async (options: { port: number; apiOnly?: boolean }) => {
    if (!options.apiOnly && !existsSync(webFolder)) {
      program.error('The canvas is not built yet. Run "pnpm build" first.');
    }
    try {
      const server = await start({
        folder: dataFolder(),
        port: options.port,
        ...(!options.apiOnly && { webFolder }),
      });
      console.log(`${PRODUCT_NAME} is running at ${server.url}`);
      console.log("Press Ctrl+C to stop.");
      for (const signal of ["SIGINT", "SIGTERM"] as const) {
        process.once(signal, async () => {
          await server.close();
          process.exit(0);
        });
      }
    } catch (error) {
      if (error instanceof AlreadyRunning) program.error(error.message);
      if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
        program.error(
          `Port ${options.port} is used by another program. Choose another with --port.`,
        );
      }
      throw error;
    }
  });

await program.parseAsync();

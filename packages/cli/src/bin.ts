#!/usr/bin/env node
import { existsSync } from "node:fs";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import type { AgentToken } from "@planner/schema";
import { PRODUCT_NAME } from "@planner/schema/product";
import {
  AlreadyRunning,
  DEFAULT_PORT,
  dataFolder,
  networkAddress,
} from "@planner/server";
import { Command, InvalidArgumentError } from "commander";
import type { BackupOptions } from "./backup.ts";
import type { CheckCommand } from "./check.ts";
import { ask, phoneLink, signInLink } from "./local.ts";

const webFolder = fileURLToPath(new URL("../../web/dist", import.meta.url));

function toPort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new InvalidArgumentError("Use a number from 0 to 65535.");
  }
  return port;
}

type StartCommand = {
  port: number;
  canvasAt?: string;
  lan?: string | true;
};

const program = new Command(PRODUCT_NAME).description(
  "A visual planner for coding agents.",
);

async function printLink() {
  console.log("\nOpen this link to sign in. It works once:");
  console.log(`  ${await signInLink()}\n`);
  const phone = await phoneLink();
  if (phone) {
    console.log("On your phone, in the same network, type this address.");
    console.log("It works once, within 10 minutes:");
    console.log(`  ${phone}\n`);
  }
  return phone;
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
  .option(
    "--lan [address]",
    "also let devices on your private network open it, such as your phone",
  )
  .action(async (options: StartCommand) => {
    if (!options.canvasAt && !existsSync(webFolder)) {
      program.error('The canvas is not built yet. Run "pnpm build" first.');
    }
    try {
      const lan = options.lan;
      const network =
        lan && (await networkAddress(lan === true ? undefined : lan));
      const { start } = await import("@planner/server/start");
      const server = await start({
        folder: dataFolder(),
        port: options.port,
        ...(network && { network }),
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
      if (network) {
        console.log(
          "The connection to your phone is not encrypted. Only use --lan on a network you trust.",
        );
      }
      console.log("Press Ctrl+C to stop.");
    } catch (error) {
      if (error instanceof AlreadyRunning) {
        console.log(error.message);
        const phone = await printLink();
        if (options.lan && !phone) {
          console.log("To use --lan, stop it first and start it again.");
        }
        return;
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

// agent.INIT.1
program
  .command("init [folder]")
  .description("Connect a Git repository to a project and to Claude Code.")
  .option("--project <name>", "use this project instead of making one")
  .action(async (folder = ".", options: { project?: string }) => {
    const { init } = await import("./init.ts");
    for (const line of await init(folder, options.project)) console.log(line);
  });

// backup.DATA.1
program
  .command("backup [file]")
  .description("Write every record to one file.")
  .option("--include-key", "also include the private key that signs approvals")
  .action(async (file: string | undefined, options: BackupOptions) => {
    const { backup } = await import("./backup.ts");
    for (const line of await backup(file, options)) console.log(line);
  });
program
  .command("restore <file>")
  .description("Load a backup into an empty data folder.")
  .action(async (file: string) => {
    const { restore } = await import("./backup.ts");
    for (const line of await restore(file)) console.log(line);
  });

// trace.CHECK.1
program
  .command("check [folder]")
  .description("Compare the code with the approved plans. Needs no server.")
  .option("--report <file...>", "JUnit reports of the tests that ran")
  .option("--trust <commit>", "trust only the keys in this commit")
  .option("--summary <file>", "also add the result to this Markdown file")
  .option("--code-at <url>", "where the summary links to for code")
  .action(async (folder = ".", options: CheckCommand) => {
    const { check } = await import("./check.ts");
    if (!(await check(folder, options))) process.exitCode = 1;
  });

// agent.HOOK.1
program
  .command("hook")
  .description("Checks that Claude Code runs on its own.")
  .command("pre-edit")
  .description("Decide on an edit, given as JSON on standard input.")
  .action(async () => {
    const { preEdit } = await import("./hook.ts");
    const answer = await preEdit(await text(process.stdin));
    if (answer) console.log(JSON.stringify(answer));
  });

try {
  await program.parseAsync();
} catch (error) {
  program.error(error instanceof Error ? error.message : String(error));
}

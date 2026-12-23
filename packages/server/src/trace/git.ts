import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Runs Git in a folder. Null means that it failed. */
export async function git(folder: string, ...args: string[]) {
  try {
    const { stdout } = await run("git", ["-C", folder, ...args], {
      maxBuffer: 256 * 1024 * 1024,
    });
    return stdout.trim();
  } catch {
    return null;
  }
}

/** The address that anyone could read a remote at, if it has one. */
export function publicAddress(remote: string): string | null {
  const short = remote.match(/^(?:[\w.-]+@)?([\w.-]+\.[a-z]+):(?!\/\/)(.+)$/i);
  if (short) return `https://${short[1]}/${short[2]}`;
  try {
    const { protocol, hostname, port, pathname } = new URL(remote);
    if (protocol === "ssh:" || protocol === "git:") {
      return `https://${hostname}${pathname}`;
    }
    if (protocol !== "https:" && protocol !== "http:") return null;
    // Without the user name and password that the address may have in it.
    return `${protocol}//${hostname}${port && `:${port}`}${pathname}`;
  } catch {
    return null; // A folder on this computer.
  }
}

export type Visibility = "local" | "private" | "public" | "unknown";

// trace.EXPORT.1
/**
 * Finds out whether strangers can read a repository, by asking its Git host
 * without signing in. Nothing about the plan is sent.
 */
export async function visibilityOf(folder: string): Promise<Visibility> {
  const names = (await git(folder, "remote"))?.split("\n").filter(Boolean);
  if (!names) return "unknown";
  const found = await Promise.all(
    names.map(async (name): Promise<Visibility> => {
      const remote = await git(folder, "remote", "get-url", name);
      if (!remote) return "unknown";
      const address = publicAddress(remote);
      return address ? askHost(address) : "local";
    }),
  );
  const worst: Visibility[] = ["public", "unknown", "private"];
  return worst.find((one) => found.includes(one)) ?? "local";
}

async function askHost(address: string): Promise<Visibility> {
  try {
    await run(
      "git",
      [
        "-c",
        "credential.helper=",
        "-c",
        "core.askPass=",
        "-c",
        "http.extraHeader=",
        "ls-remote",
        "--exit-code",
        address,
        "HEAD",
      ],
      {
        timeout: 8000,
        env: {
          ...process.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_ASKPASS: "",
          SSH_ASKPASS: "",
          GCM_INTERACTIVE: "never",
          LC_ALL: "C",
        },
      },
    );
    return "public";
  } catch (error) {
    const { stderr = "", code } = error as { stderr?: string; code?: unknown };
    if (code === 2) return "public"; // It answered, but has no commits yet.
    // A host says the same for a private repository and for a missing one.
    return /could not read Username|Authentication failed|terminal prompts disabled/i.test(
      stderr,
    )
      ? "private"
      : "unknown";
  }
}

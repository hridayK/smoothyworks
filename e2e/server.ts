import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs "planner start" for the browser tests, with data of its own.
const folder = join(tmpdir(), "planner-e2e");
rmSync(folder, { recursive: true, force: true });
process.env.PLANNER_DATA_DIR = folder;
process.argv.push("start", "--port", "4318");
await import("../packages/cli/src/bin.ts");

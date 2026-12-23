import { rmSync } from "node:fs";
import { dataFolder } from "./places.ts";

// Runs "planner start" for the browser tests, with data of its own.
rmSync(dataFolder, { recursive: true, force: true });
process.env.PLANNER_DATA_DIR = dataFolder;
process.argv.push("start", "--port", "4318");
await import("../packages/cli/src/bin.ts");

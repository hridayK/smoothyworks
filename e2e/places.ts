import { tmpdir } from "node:os";
import { join } from "node:path";

/** Data of the test server. It is emptied at the start of each run. */
export const dataFolder = join(tmpdir(), "planner-e2e");
export const storageState = join(dataFolder, "signed-in.json");

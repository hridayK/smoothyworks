import { homedir } from "node:os";
import { join } from "node:path";
import { PRODUCT_NAME } from "@planner/schema/product";

/** Where this computer keeps app data. PLANNER_DATA_DIR overrides it. */
export function dataFolder(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string {
  const chosen = env[`${PRODUCT_NAME.toUpperCase()}_DATA_DIR`];
  if (chosen) return chosen;
  const home = homedir();
  if (platform === "win32") {
    return join(
      env.LOCALAPPDATA ?? join(home, "AppData", "Local"),
      PRODUCT_NAME,
    );
  }
  if (platform === "darwin") {
    return join(home, "Library", "Application Support", PRODUCT_NAME);
  }
  return join(env.XDG_DATA_HOME ?? join(home, ".local", "share"), PRODUCT_NAME);
}

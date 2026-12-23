import { defineConfig, devices } from "@playwright/test";
import { storageState } from "./e2e/places.ts";

const url = "http://127.0.0.1:4318";

// Set BROWSER_PATH to test with a browser that is already installed.
const executablePath = process.env.BROWSER_PATH;

export default defineConfig({
  globalSetup: "./e2e/signIn.ts",
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "line",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: url,
    storageState,
    actionTimeout: 5000,
    ...(executablePath && { launchOptions: { executablePath } }),
  },
  webServer: {
    command: "pnpm build && node e2e/server.ts",
    url,
  },
});

import { defineConfig, devices } from "@playwright/test";

const url = "http://127.0.0.1:4318";

// Set BROWSER_PATH to test with a browser that is already installed.
const executablePath = process.env.BROWSER_PATH;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  reporter: "line",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: url,
    actionTimeout: 5000,
    ...(executablePath && { launchOptions: { executablePath } }),
  },
  webServer: {
    command:
      "pnpm --filter @planner/web build && pnpm --filter @planner/web preview --port 4318 --strictPort",
    url,
  },
});

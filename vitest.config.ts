import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Making a database on disk takes six seconds, and much longer while the
    // browser tests run too. These limits only stop a test that hangs.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    reporters: ["default", "junit"],
    outputFile: { junit: "reports/vitest.xml" },
    include: ["{packages,apps}/*/src/**/*.test.{ts,tsx}", "tests/**/*.test.ts"],
  },
});

import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Opening a database takes a second or two on a busy computer.
    testTimeout: 20_000,
    hookTimeout: 20_000,
    include: ["{packages,apps}/*/src/**/*.test.{ts,tsx}", "tests/**/*.test.ts"],
  },
});

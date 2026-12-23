import { defineConfig } from "drizzle-kit";

// Run "pnpm --filter @planner/server migrations" after changing the tables.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/tables.ts",
  casing: "snake_case",
  out: "./migrations",
});

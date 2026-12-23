import type { Plan } from "./plan.ts";

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, inner]) => [key, sorted(inner)]),
  );
}

// server.API.1
/** SHA-256 of what a plan says. The layout is left out, so moving is free. */
export async function contentHash(plan: Plan): Promise<string> {
  const { layout: _, ...content } = plan;
  const bytes = new TextEncoder().encode(JSON.stringify(sorted(content)));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

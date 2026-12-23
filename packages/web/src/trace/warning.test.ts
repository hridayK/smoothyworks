import { expect, test } from "vitest";
import { approvalWarning } from "./warning.ts";

test("trace.EXPORT.1: approving warns about a public or unknown repository", () => {
  const ask = (visibility: "local" | "private" | "public" | "unknown") =>
    approvalWarning(2, 0, { folder: "/shop", visibility });
  expect(ask("public")).toContain("that repository is public");
  expect(ask("unknown")).toContain("could not be checked");
  expect(ask("private")).toBeNull();
  expect(ask("local")).toBeNull();
  const none = { folder: null, visibility: "local" } as const;
  expect(approvalWarning(2, 0, none)).toBeNull();
  expect(approvalWarning(2, 1, none)).toBe(
    "1 comment is still open.\n\nApprove revision 2 anyway?",
  );
});

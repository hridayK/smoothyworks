import { PRODUCT_NAME } from "@planner/schema";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { api, messageOf } from "./api.ts";
import { replaceWith } from "./route.ts";

// auth.PERSON.1
/** Where the link that the command line prints leads to. */
export function SignIn() {
  const queries = useQueryClient();
  const [problem, setProblem] = useState<string | null>(null);
  const used = useRef(false);
  useEffect(() => {
    if (used.current) return; // The link works once, so it is sent once.
    used.current = true;
    api.signIn(window.location.hash.slice(1)).then(
      async () => {
        await queries.resetQueries();
        replaceWith("/");
      },
      (error) => setProblem(messageOf(error)),
    );
  }, [queries]);
  if (problem) return <SignedOut reason={problem} />;
  return (
    <main className="p-8">
      <p role="status">Signing in</p>
    </main>
  );
}

export function SignedOut({ reason }: { reason?: string }) {
  return (
    <main className="mx-auto max-w-lg space-y-3 p-8">
      <h1 className="text-lg font-semibold">Sign in from the terminal</h1>
      {reason && <p role="alert">{reason}</p>}
      <p>
        Run <code className="font-mono">{PRODUCT_NAME} start</code> and open the
        link it prints. If it is already running, this prints a new link.
      </p>
    </main>
  );
}

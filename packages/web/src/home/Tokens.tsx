import { type AgentToken, PRODUCT_NAME } from "@planner/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api } from "../api.ts";
import { Button, inputClass } from "../ui.tsx";

const VARIABLE = `${PRODUCT_NAME.toUpperCase()}_TOKEN`;

type TokensProps = {
  attempt: (work: () => Promise<unknown>) => Promise<boolean>;
};

// auth.AGENT.3
/** Makes, lists and revokes the tokens that agents sign in with. */
export function Tokens({ attempt }: TokensProps) {
  const queries = useQueryClient();
  const { data = [] } = useQuery({
    queryKey: ["tokens"],
    queryFn: api.tokens,
  });
  const [name, setName] = useState("Claude Code");
  // Only kept here, because the server cannot show it again.
  const [made, setMade] = useState<string | null>(null);
  const active = data.filter((token) => token.revokedAt === null);

  const run = (work: () => Promise<unknown>) =>
    attempt(async () => {
      await work();
      await queries.invalidateQueries({ queryKey: ["tokens"] });
    });

  async function create(event: FormEvent) {
    event.preventDefault();
    await run(async () => setMade((await api.createToken(name)).token));
  }

  async function revoke(token: AgentToken) {
    const question = `Revoke "${token.name}"? Agents that use it lose access at once. This cannot be undone.`;
    if (window.confirm(question)) await run(() => api.revokeToken(token.id));
  }

  return (
    <section aria-label="Agent tokens" className="space-y-3">
      <h2 className="font-semibold">Agent tokens</h2>
      <p className="text-sm text-muted">
        Claude Code signs in with a token. One is enough for all your projects.
      </p>
      {made && <NewToken token={made} onDone={() => setMade(null)} />}
      {active.length > 0 && (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {active.map((token) => (
            <li
              key={token.id}
              className="flex items-center gap-3 py-2 pr-3 pl-4 max-md:flex-wrap"
            >
              <span className="mr-auto font-medium">{token.name}</span>
              <span className="text-sm text-muted">
                Made on {new Date(token.createdAt).toLocaleString()}
              </span>
              <Button
                aria-label={`Revoke ${token.name}`}
                onClick={() => revoke(token)}
              >
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
      {window.isSecureContext ? (
        <form onSubmit={create} className="flex items-end gap-2">
          <label className="flex-1 text-sm font-medium">
            Token name
            <input
              className={`mt-1 block w-full font-normal ${inputClass}`}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <Button type="submit" disabled={!name.trim() || made !== null}>
            Create token
          </Button>
        </form>
      ) : (
        <p className="text-sm text-muted">
          Tokens can only be made on the computer that runs {PRODUCT_NAME}.
        </p>
      )}
    </section>
  );
}

function NewToken({ token, onDone }: { token: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);
  const windows = navigator.userAgent.includes("Windows");
  const command = windows
    ? `setx ${VARIABLE} "${token}"`
    : `export ${VARIABLE}="${token}"`;
  return (
    <div className="space-y-3 rounded-lg border border-line bg-surface p-4 text-sm">
      <p>
        This token is shown only once.{" "}
        {windows
          ? "Run this command in a terminal:"
          : "Add this line to your shell profile:"}
      </p>
      <pre className="overflow-x-auto rounded-md border border-line p-2 text-xs">
        {command}
      </pre>
      <p className="text-muted">
        Then start Claude Code from a new terminal. Do not paste the token into
        a chat or a file you commit.
      </p>
      <div className="flex gap-2">
        <Button
          onClick={async () => {
            await navigator.clipboard.writeText(command);
            setCopied(true);
          }}
        >
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  );
}

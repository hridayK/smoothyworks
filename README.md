# smoothyworks

Attempting to structure AI lead development.

A visual planner for coding agents. An agent drafts a feature as a graph of
components and numbered steps, you edit and approve it in the browser, and a
pull request check shows which steps made it into the code.

The product has no final name yet. The command and packages use `planner`.

**Status:** early development. You can draw, comment on, submit, compare
and approve plans, and keep a glossary for each project. Claude Code can draft
plans and answer comments, and waits for approval before it edits code.

## Development

You need Node 26 and pnpm 12.

```sh
pnpm install
pnpm exec playwright install chromium webkit   # once, for the browser tests
pnpm start    # build the canvas, run it and print a link to sign in
pnpm dev      # the same for development, with changes shown at once
pnpm planner  # any other command, such as: pnpm planner token list
pnpm check    # type check, lint and tests
pnpm format   # fix formatting and safe lint issues
```

The server only listens on your own computer. The sign-in link works once and
keeps that browser signed in for 30 days. Run `pnpm start` again for a new link.

Approving a plan signs it with a key in the data folder that only your user
account can read. This prevents mistakes. It does not stop a program that runs
as you, which could read the key too.

### Connect Claude Code to a repository

With the server running:

```sh
pnpm planner token create "Claude Code"   # shown once
pnpm planner init ../my-repository        # safe to run again
```

Keep the token in the `PLANNER_TOKEN` environment variable, and start Claude Code
from a new terminal. `init` adds `planner.json` with the project ID, an entry in
`.mcp.json`, a skill, and a hook in `.claude/settings.local.json`. It leaves
other settings as they are. Commit everything but `settings.local.json`, which
holds paths of this computer.

The hook refuses edits until the newest revision of the plan is approved, or a
small patch is declared. It asks you when the server is off. It covers the file
editing tools of Claude Code, not files written by shell commands.

### Data

Data is kept in your app data folder: `%LOCALAPPDATA%\planner` on Windows,
`~/Library/Application Support/planner` on macOS and `~/.local/share/planner` on
Linux. Set `PLANNER_DATA_DIR` to use another folder.

```sh
pnpm planner backup my-backup.json    # works while the server runs
pnpm planner restore my-backup.json   # only into an empty data folder
```

A backup holds every plan, comment, approval and glossary term as plain records.
Browsers have to sign in again after a restore. The private signing key is left
out unless you add `--include-key`. Without it, old approvals can still be
checked, and a new key is made for new ones. Keep a backup that has the key
somewhere safe, because it can approve plans as you.

The app loads nothing from outside addresses.

After changing `packages/server/src/tables.ts`, run
`pnpm --filter @planner/server migrations`.

## License

[Apache 2.0](LICENSE)

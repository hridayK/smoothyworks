# smoothyworks

Attempting to structure AI lead development.

A visual planner for coding agents. An agent drafts a feature as a graph of
components and numbered steps, you edit and approve it in the browser, and a
pull request check shows which steps made it into the code.

The product has no final name yet. The command and packages use `planner`.

**Status:** early development. You can draw, comment on, submit, compare
and approve plans, and keep a glossary for each project. Connecting an agent
comes next.

## Development

You need Node 26 and pnpm 12.

```sh
pnpm install
pnpm exec playwright install chromium   # once, for the browser tests
pnpm start    # build the canvas, run it and print a link to sign in
pnpm dev      # the same for development, with changes shown at once
pnpm planner  # any other command, such as: pnpm planner token list
pnpm check    # type check, lint and tests
pnpm format   # fix formatting and safe lint issues
```

The server only listens on your own computer. The sign-in link works once and
keeps that browser signed in for 30 days. Run `pnpm start` again for a new link.
Safari does not accept the sign-in cookie on a local address, so use another
browser.

Approving a plan signs it with a key in the data folder that only your user
account can read. This prevents mistakes. It does not stop a program that runs
as you, which could read the key too.

Data is kept in your app data folder: `%LOCALAPPDATA%\planner` on Windows,
`~/Library/Application Support/planner` on macOS and `~/.local/share/planner` on
Linux. Set `PLANNER_DATA_DIR` to use another folder.

After changing `packages/server/src/tables.ts`, run
`pnpm --filter @planner/server migrations`.

## License

[Apache 2.0](LICENSE)

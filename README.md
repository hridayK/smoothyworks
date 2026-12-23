# smoothyworks

Attempting to structure AI lead development.

A visual planner for coding agents. An agent drafts a feature as a graph of
components and numbered steps, you edit and approve it in the browser, and a
pull request check shows which steps made it into the code.

The product has no final name yet. The command and packages use `planner`.

**Status:** early development. You can draw, comment on and submit plans, and
keep a glossary for each project. Approving plans and connecting an agent come
next.

## Development

You need Node 26 and pnpm 12.

```sh
pnpm install
pnpm exec playwright install chromium   # once, for the browser tests
pnpm start    # build the canvas and run it at http://127.0.0.1:4317
pnpm dev      # the same for development, at http://127.0.0.1:5173
pnpm check    # type check, lint and tests
pnpm format   # fix formatting and safe lint issues
```

The server only listens on your own computer. It does not ask who is calling
yet, so other programs on the computer can read and change your plans.

Data is kept in your app data folder: `%LOCALAPPDATA%\planner` on Windows,
`~/Library/Application Support/planner` on macOS and `~/.local/share/planner` on
Linux. Set `PLANNER_DATA_DIR` to use another folder.

After changing `packages/server/src/tables.ts`, run
`pnpm --filter @planner/server migrations`.

## License

[Apache 2.0](LICENSE)

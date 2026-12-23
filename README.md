# smoothyworks

Attempting to structure AI lead development.

A visual planner for coding agents. An agent drafts a feature as a graph of
components and numbered steps, you edit and approve it in the browser, and a
pull request check shows which steps made it into the code.

The product has no final name yet. The command and packages use `planner`.

**Status:** early development. There is a prototype of the canvas, which keeps
its data in your browser.

## Development

You need Node 26 and pnpm 12.

```sh
pnpm install
pnpm exec playwright install chromium   # once, for the browser tests
pnpm dev      # open the canvas prototype
pnpm check    # type check, lint and tests
pnpm format   # fix formatting and safe lint issues
```

## License

[Apache 2.0](LICENSE)

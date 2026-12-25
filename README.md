# smoothyworks

Attempting to structure AI lead development.

A visual planner for coding agents. An agent drafts a feature as a graph of
components and numbered steps, you edit and approve it in the browser, and a
pull request check shows which steps made it into the code.

The product has no final name yet. The command and packages use `planner`.

**Status:** early development. You can draw, comment on, submit, compare
and approve plans, and keep a glossary for each project. Claude Code can draft
plans and answer comments, and waits for approval before it edits code. The
canvas and a pull request check show which steps are in the code.

## How to use it

You need Git, Node 26, pnpm 12 and Claude Code. There is no installer yet, so
you run it from this repository. Run every `pnpm` command below in this folder.

### 1. Start it

```sh
pnpm install   # once
pnpm start     # keep this terminal open
```

Open the link it prints. The link works once and keeps that browser signed in
for 30 days. Run `pnpm start` again for a new link. The server can only be
reached from your own computer.

**To review plans on your phone**, stop the server and start it with:

```sh
pnpm start --lan
```

It also prints a short address. Type it on your phone, in the same Wi-Fi, within
10 minutes. It works once and keeps the phone signed in for 30 days. If Windows
asks, allow Node.js on private networks only. When several networks are found,
choose one with `--lan 192.168.1.5`.

The connection to your phone is not encrypted, so someone on the same network
could read it and act as you in the planner. Only use `--lan` on a network you
trust. Agents, command line routes and new tokens keep working only on your
computer.

To look around first, create a project, press **Import** and choose
`examples/notifications.json` from this repository.

### 2. Connect your repository

On the start page, go to **Agent tokens** and press **Create token**. The token is
shown only once, in a command that saves it as an environment variable:

```sh
setx PLANNER_TOKEN "<the token>"      # Windows
export PLANNER_TOKEN="<the token>"    # macOS and Linux, in your shell profile
```

To make it in a terminal instead, run `pnpm planner token create "Claude Code"`.

Then connect the repository you want to build in, from a second terminal:

```sh
pnpm planner init ../my-repository    # safe to run again
```

One repository is one project. `init` adds these files and keeps your other
settings:

| File | What it does | Commit it? |
| --- | --- | --- |
| `planner.json` | Names the project | Yes |
| `.mcp.json` | Lets Claude Code reach the planner | Yes |
| `.claude/skills/visual-plan/` | Teaches Claude Code how to plan | Yes |
| `.claude/settings.local.json` | Holds the hook that blocks edits without a plan | No, it has paths of this computer |

Run `init` again if you move the repository.

### 3. Ask for a feature

Open a **new** terminal in your repository, so it knows the token. Start Claude
Code on a new branch and ask as you normally would:

> Add email notifications when an order ships.

Claude Code drafts a plan, gives you a link and stops. Typos and other very small
fixes need no plan. It declares those as a small patch and makes them right away.

### 4. Review the plan

Each box is a part of the system. Open one to see its steps, which are the things
the code must do. Each step has an ID, such as `orders.EMAIL.1`.

- **To change it yourself**, edit it on the canvas, then press **Submit**.
- **To ask for a change**, select a box, line or step and write a comment. Then
  tell Claude Code to read your comments. Reload the page to see its new version.
- **To ask for a change to the whole plan**, press **Request changes**. The plan
  cannot be approved until there is a new version or you withdraw the request.
- **To see what changed** between two versions, press **Compare**.
- **To remove a plan**, press the back arrow to see all plans, then press
  **Delete**. A plan that was approved before can only be archived, and you can
  restore it later.
- **To remove a project**, press **Delete** next to its name. Nothing changes in
  your repository. Run `init` there again to bring the project back.
- **To look up a word**, open the **Glossary**. Claude Code can suggest terms, and
  you decide which ones to keep.

### 5. Approve it

Press **Approve**, then tell Claude Code to continue. Saying "looks good" in the
chat is not enough. If the plan changes later, edits stop until you approve the
new version.

Approving also saves the plan in your repository. You are warned first when that
repository is public, or when that is not clear. Commit these files with your
code:

| File | Holds |
| --- | --- |
| `.plans/<feature>.yaml` | The approved plan and its signature |
| `.plans/<feature>.accepted.yaml` | The steps you accepted in step 6 |
| `.plans/keys/` | Public keys that prove who approved |
| `.plans/glossary.yaml` | What the words mean |

### 6. Follow the build

Claude Code puts the ID of each step in a comment above its code, and in the name
of a test. Go back to the canvas to see how far each step is:

| State | Meaning |
| --- | --- |
| Planned | No code names the step yet |
| Tagged | A comment in the code names it |
| Tested | A passing test names it too |
| Accepted | You looked at the code and accepted it |
| Needs review | The step or its code changed after you accepted it |

Select a step to read its code or open it in VS Code. Press **Accept this code**
when it does what the step says.

To see Tested, set up your tests to write a JUnit report, and add its path to
`planner.json`. Keep the project ID that is already there:

```json
{ "project": "...", "testReports": ["reports/junit.xml"] }
```

### 7. Check that nothing was missed

```sh
pnpm planner check ../my-repository   # works without the server
```

It fails when a step is missing, when the code names a step that is not in the
plan, or when a plan has no valid signature. It only warns about steps that are
Tagged or Needs review.

To check every pull request on GitHub, add this after the step that runs your
tests:

```yaml
- uses: hridayK/smoothyworks@main
  with:
    reports: reports/junit.xml
```

Merge `planner.json` and `.plans/keys/` into your main branch first. The check
trusts only the keys that are already there, so a pull request cannot approve
itself. The job uses Node 26 from this step on.

### If something goes wrong

| Problem | What to do |
| --- | --- |
| Claude Code has no `planner` tools | Check that `pnpm start` is running and `PLANNER_TOKEN` is set, then restart Claude Code from a new terminal |
| Every edit asks for permission, because the planner is not running | Run `pnpm start` |
| Edits are refused | Approve the newest version of the plan |
| The canvas does not show a new version | Reload the page |
| All steps stay Planned | Run `init` again while the server runs, and check that the code has the step IDs in comments |
| Steps stay Tagged | Run your tests, and check `testReports` in `planner.json` |
| The plan is approved but not saved | Press **Save to repository** |

### What it does not protect against

The hook covers the file editing tools of Claude Code, not files written by shell
commands. Approvals are signed with a key that only your user account can read.
This prevents mistakes, but it does not stop a program that runs as you.

### Your data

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

The app loads nothing from outside addresses. When you approve a plan, the
server asks the Git host of the connected repository whether it is public. That
sends only the address of the repository.

## Development

```sh
pnpm install
pnpm exec playwright install chromium webkit   # once, for the browser tests
pnpm dev      # run it, with changes to the code shown at once
pnpm planner  # any other command, such as: pnpm planner token list
pnpm check    # type check, lint and tests
pnpm format   # fix formatting and safe lint issues
```

After changing `packages/server/src/tables.ts`, run
`pnpm --filter @planner/server migrations`.

## License

[Apache 2.0](LICENSE)

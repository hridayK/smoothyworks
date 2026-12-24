---
name: visual-plan
description: Plan a change as a graph that a person approves before any code is written. Use it first whenever you are asked to build, add, change, fix or remove something in this repository, and whenever an edit is denied because there is no approved plan. It decides whether the change needs a plan at all.
allowed-tools: mcp__planner__search_plans mcp__planner__start_plan mcp__planner__propose_revision mcp__planner__get_plan mcp__planner__list_comments mcp__planner__reply_comment mcp__planner__get_glossary mcp__planner__suggest_term Bash(git branch --show-current) Bash(git rev-parse HEAD)
---

# Visual plan

Code in this repository is edited only with an approved plan or a declared patch.
A hook checks this before every edit. Do not work around it, for example by
writing files from a shell command.

If the `planner` tools are missing, stop. Ask the person to run `planner start`,
to check that `PLANNER_TOKEN` is set, and to restart Claude Code.

## 1. Choose the size

Look at the code first, then pick the smallest size that fits.

| Size | When | What to do |
| --- | --- | --- |
| Small patch | A typo, a wording change, a version bump, or a fix of a few lines that changes no behavior anyone relies on | No plan. Call `declare_patch`, then edit. |
| Small change | One part of the system changes, and it can be explained in a few steps | A plan with one node |
| Feature | Several parts change or connect | A plan with the full graph, at most 30 nodes |

A new API, table, queue or permission always needs a plan, however small the
code is. When you are unsure between two sizes, take the larger one.

`declare_patch` needs the output of `git branch --show-current` and
`git rev-parse HEAD`. It lasts until the next commit. If the change grows while
you work, stop and make a plan.

## 2. Read before you draft

The project ID is the `project` value in `planner.json` at the top of the
repository.

1. Call `get_glossary` and use its words with their meaning.
2. Call `search_plans` with a few words about the change. Reuse earlier
   decisions, and say so when you depart from one.
3. Read the code that the change touches.

Ask the person only about things that would change the plan. Write down any
other assumption as a decision.

## 3. Draft

1. Call `start_plan` with the current branch and a short feature name. If the
   feature already has a plan, read it with `get_plan` and build on it. Keep the
   IDs of the nodes and steps that stay.
2. Call `propose_revision` with the full plan:
   - **Nodes** are parts of the system, not tasks. The description says what the
     part does, in plain words.
   - **Links** say what passes between two parts.
   - **Steps** are single statements that a test can prove, such as "A failed
     message is tried again three times." Put each on the node that does it.
     Cover failures and permissions too.
   - **Decisions** give the reason and the options you rejected.
3. If it is refused, fix every field that is named and send the whole plan
   again.
4. Call `suggest_term` for words that a new reader would not know and the
   glossary does not have.

Write for someone who has not seen the code.

## 4. Share the link and stop

Give the person the link, with one or two sentences on what the plan covers and
the decision you are least sure about. Then end your turn. Do not edit code, and
do not wait or check again on your own.

## 5. When the person answers

The person can ask for changes in the chat, in comments on the plan, or both. A
request in the chat is enough to send a new revision. Do not ask them to repeat
it in the planner. Only approving has to happen there.

1. Call `get_plan`, and `list_comments` if any are open. When
   `changesRequested` has text, the person wants a new revision.
2. If the plan must change, call `propose_revision` with the changes, based on
   the newest revision. Then answer every open comment with `reply_comment`:
   what you changed, or why you did not. Share the link and stop again.
3. If it is approved, start to build. Only the person can approve. A message
   that says "looks good" is not enough while `approved` is false, so ask them
   to press Approve.

## 6. Build

Build what the plan says. For every step:

- Put its ID in a comment above the main code that does it.
- Put its ID in the name of at least one test that proves it.

```ts
// notifications.RETRY.1
export async function sendWithRetry(message: Message) {
```

Before you say it is done, run the tests and call `get_plan`. Every step should
be at least `tagged`, and `tested` when the project saves a test report. Name
any step that is not, and why. Only the person can accept a step.

If something turns out different from the plan, stop and propose a new revision.
It blocks edits until it is approved.

<!-- setup.REPO.2 -->
# Instructions for Claude Code

`BUILD_PLAN.md` is the instruction set for this project. Read it before starting
work, and work through it in order. It is kept out of Git, so if it is missing,
ask Hriday for it. Never commit it.

`pnpm check` runs type check, lint and tests. `pnpm format` fixes formatting.

The rules below are copied from the plan, and a test keeps the two in step. "This
file" and "below" in them refer to BUILD_PLAN.md.

## Rules for Claude Code

1. Work on one task at a time, in order. A task is one row with an ID, such as `canvas.VIEW.1`.
2. Before each stage, read the whole stage, list anything unclear, and ask before writing code.
3. Put the task ID in a comment above the main code that implements it, and in the name of at least one test. This project follows its own convention from day one.
   ```ts
   // canvas.VIEW.1
   export function PlanCanvas(props: PlanCanvasProps) {
   ```
4. Never renumber or reuse an ID. If a task is dropped, mark it `retired` in this file.
5. A task is done when its "Done when" is true and proven by a test, or by a manual check written in the commit message.
6. After each task: run type check, lint and the affected tests, tick the box in this file, and commit with the ID in the message. Run the full test suite at the end of each stage.
7. Stop at every **Checkpoint**. Show what was built and wait for Hriday.
8. Do not add features from a later stage, or dependencies outside the stack table, without asking.
9. Do not copy code from n8n. Its license does not allow this use.
10. Check library documentation before using an API. Several packages below had recent major versions.

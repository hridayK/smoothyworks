import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import example from "../examples/notifications.json" with { type: "json" };
import { newProject, nodes, open, saved, shown } from "./helpers.ts";

async function exported(page: Page): Promise<string> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("notifications.json");
  return readFile(await file.path(), "utf8");
}

const importText = (page: Page, project: string, text: string) =>
  page
    .getByRole("region", { name: project })
    .getByLabel("Plan file")
    .setInputFiles({
      name: "plan.json",
      mimeType: "application/json",
      buffer: Buffer.from(text),
    });

async function change(page: Page) {
  await page.getByRole("button", { name: "Add node" }).click();
  await expect(nodes(page)).toHaveCount(5);
  await page.getByLabel("New comment").fill("What does this do?");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByRole("img", { name: "1 open comment" })).toBeVisible();
}

test("canvas.SAVE.1: changes and comments are still there after a reload", async ({
  page,
}) => {
  await open(page);
  await change(page);
  await saved(page);
  await page.reload();
  await shown(page, 5);
  await expect(page.getByRole("img", { name: "1 open comment" })).toBeVisible();
});

test("canvas.SAVE.1: an exported plan imports without differences", async ({
  page,
}) => {
  await open(page);
  await change(page);
  const first = await exported(page);
  const url = page.url();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(nodes(page)).toHaveCount(4);
  await saved(page);

  // Each test has its own project, but they share a name.
  const answer = await page.request.get(url.replace("/plans", "/api/plans"));
  const { project } = await answer.json();
  const name = `Export ${project.id}`;
  await page.request.patch(`/api/projects/${project.id}`, { data: { name } });
  await page.getByRole("link", { name: "All plans" }).click();
  page.on("dialog", (dialog) => dialog.accept());
  await importText(page, name, first);
  await shown(page, 5);
  expect(page.url()).toBe(url);
  expect(await exported(page)).toBe(first);
});

test("canvas.SAVE.1: a bad file changes nothing and says what is wrong", async ({
  page,
}) => {
  const name = `Bad file ${Date.now()}`;
  await newProject(page, name);
  await page.goto("/");
  const plan = structuredClone(example);
  if (plan.links[0]) plan.links[0].to = "gone";
  await importText(page, name, JSON.stringify(plan));
  await expect(page.getByRole("alert")).toContainText(
    'links.0.to: Link "api-topic" points to a missing node, "gone".',
  );
  await importText(page, name, "hello");
  await expect(page.getByRole("alert")).toContainText("not JSON");
  await expect(page.getByRole("region", { name })).toContainText(
    "No plans yet.",
  );
});

test("canvas.SAVE.1: declining an import keeps the current plan", async ({
  page,
}) => {
  const name = `Declined ${Date.now()}`;
  await newProject(page, name);
  await page.goto("/");
  const project = page.getByRole("region", { name });
  await project
    .getByLabel("Plan file")
    .setInputFiles("examples/notifications.json");
  await shown(page, 4);
  await page.getByRole("link", { name: "All plans" }).click();
  page.on("dialog", (dialog) => dialog.dismiss());
  const other = { ...example, title: "Another title" };
  await importText(page, name, JSON.stringify(other));
  await expect(project.getByRole("link")).toContainText("Notification system");
});

test("canvas.TEXT.1: the plan can be read as text and back as a graph", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Show text" }).click();
  const main = page.getByRole("main");
  await expect(main).toContainText("notifications.CHANNEL.2: Record the");
  await expect(main).toContainText("Rejected: Redis.");
  await page.getByRole("button", { name: "Show graph" }).click();
  await expect(nodes(page)).toHaveCount(4);
});

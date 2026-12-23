import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { nodes, open } from "./helpers.ts";

async function exported(page: Page): Promise<string> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("notifications.json");
  return readFile(await file.path(), "utf8");
}

const importText = (page: Page, text: string) =>
  page.getByLabel("Plan file").setInputFiles({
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
  await open(page, 5);
  await expect(page.getByRole("img", { name: "1 open comment" })).toBeVisible();
});

test("canvas.SAVE.1: an exported plan imports without differences", async ({
  page,
  browser,
}) => {
  await open(page);
  await change(page);
  const first = await exported(page);

  const context = await browser.newContext();
  const other = await context.newPage();
  other.on("dialog", (dialog) => dialog.accept());
  await open(other);
  await importText(other, first);
  await expect(nodes(other)).toHaveCount(5);
  expect(await exported(other)).toBe(first);
  await context.close();
});

test("canvas.SAVE.1: a bad file changes nothing and says what is wrong", async ({
  page,
}) => {
  await open(page);
  const plan = JSON.parse(await exported(page)).plan;
  plan.links[0].to = "gone";
  await importText(page, JSON.stringify(plan));
  await expect(page.getByRole("alert")).toContainText(
    'links.0.to: Link "api-topic" points to a missing node, "gone".',
  );
  await importText(page, "hello");
  await expect(page.getByRole("alert")).toContainText("not JSON");
  await expect(nodes(page)).toHaveCount(4);
});

test("canvas.SAVE.1: declining an import keeps the current plan", async ({
  page,
}) => {
  await open(page);
  const original = await exported(page);
  await page.getByRole("button", { name: "Add node" }).click();
  page.on("dialog", (dialog) => dialog.dismiss());
  await importText(page, original);
  await expect(nodes(page)).toHaveCount(5);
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

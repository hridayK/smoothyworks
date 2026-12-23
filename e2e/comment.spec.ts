import { expect, type Page, test } from "@playwright/test";
import { open } from "./helpers.ts";

const comments = (page: Page) => page.getByRole("region", { name: "Comments" });
const node = (page: Page, id: string) =>
  page.locator(`.react-flow__node[data-id="${id}"]`);
const count = (page: Page, id: string) =>
  node(page, id).getByRole("img", { name: /open comment/ });

async function write(page: Page, text: string) {
  await comments(page).getByLabel("New comment").fill(text);
  await comments(page)
    .getByRole("button", { name: "Comment", exact: true })
    .click();
}

test("canvas.COMMENT.1: a comment stays on its step after the node moves", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "notifications.CHANNEL.1" }).click();
  await write(page, "Which providers?");
  const step = node(page, "channels").locator(
    '[data-step="notifications.CHANNEL.1"]',
  );
  await expect(step.getByRole("img", { name: "1 open comment" })).toBeVisible();

  const title = node(page, "channels").getByText("Delivery channels");
  const box = await title.boundingBox();
  if (!box) throw new Error("The node is not on screen");
  await page.mouse.move(box.x + 5, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 125, box.y - 40, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => (await title.boundingBox())?.x)
    .toBeGreaterThan(box.x + 80);

  await expect(step.getByRole("img", { name: "1 open comment" })).toBeVisible();
  await step.getByRole("button").click();
  await expect(comments(page)).toContainText("Which providers?");
});

test("canvas.COMMENT.1: threads on nodes and links take replies and resolve", async ({
  page,
}) => {
  await open(page);
  await node(page, "api").click();
  await write(page, "Is this public?");
  await expect(count(page, "api")).toHaveText("1");
  await comments(page).getByLabel("Reply").fill("Internal only.");
  await comments(page).getByRole("button", { name: "Reply" }).click();
  await expect(comments(page)).toContainText("Internal only.");
  await comments(page).getByRole("button", { name: "Resolve" }).click();
  await expect(count(page, "api")).toHaveCount(0);
  await comments(page).getByRole("button", { name: "Reopen" }).click();
  await expect(count(page, "api")).toHaveText("1");

  const link = page
    .getByRole("main")
    .getByRole("button", { name: "publishes request" });
  await link.click();
  await expect(comments(page)).not.toContainText("Is this public?");
  await write(page, "What format?");
  await expect(link.getByRole("img", { name: "1 open comment" })).toBeVisible();
});

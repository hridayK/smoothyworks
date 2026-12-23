import { expect, type Page, test } from "@playwright/test";
import { nodes, open } from "./helpers.ts";

const undo = (page: Page) => page.getByRole("button", { name: "Undo" });
const details = (page: Page) => page.getByRole("complementary");
const node = (page: Page, id: string) =>
  page.locator(`.react-flow__node[data-id="${id}"]`);
const links = (page: Page) => page.locator(".react-flow__edge");

test("canvas.EDIT.1: a node can be added, edited, deleted and brought back", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Add node" }).click();
  await expect(nodes(page)).toHaveCount(5);
  await details(page).getByLabel("Title").fill("Audit log");
  await details(page).getByLabel("Title").press("Enter");
  await details(page).getByLabel("Type").selectOption("database");
  const added = nodes(page).filter({ hasText: "Audit log" });
  await expect(added).toContainText("Database · 0 steps");

  await node(page, "consumer").click();
  await page.keyboard.press("Delete");
  await expect(nodes(page)).toHaveCount(4);
  await expect(links(page)).toHaveCount(1);
  await expect(
    page.getByRole("region", { name: "Retired steps" }).getByRole("button"),
  ).toHaveCount(6);

  await page.keyboard.press("Control+z");
  await expect(nodes(page)).toHaveCount(5);
  await expect(links(page)).toHaveCount(3);
  for (let i = 0; i < 3; i++) await undo(page).click();
  await expect(nodes(page)).toHaveCount(4);
  await expect(undo(page)).toBeDisabled();
  await page.keyboard.press("Control+Shift+z");
  await expect(nodes(page)).toHaveCount(5);
});

test("canvas.EDIT.1: dragging a node is one undo step", async ({ page }) => {
  await open(page);
  const channels = node(page, "channels");
  const before = await channels.boundingBox();
  if (!before) throw new Error("The node is not on screen");
  const start = { x: before.x + 100, y: before.y + 20 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 90, start.y - 30, { steps: 8 });
  await page.mouse.up();
  const x = async () => (await channels.boundingBox())?.x ?? 0;
  await expect.poll(x).toBeGreaterThan(before.x + 60);
  await undo(page).click();
  await expect.poll(x).toBeCloseTo(before.x, 0);
  await expect(undo(page)).toBeDisabled();
});

test("canvas.EDIT.1: nodes connect by dragging, and links can be edited and deleted", async ({
  page,
}) => {
  await open(page);
  await node(page, "api")
    .locator(".source")
    .dragTo(node(page, "consumer").locator(".target"));
  await expect(links(page)).toHaveCount(4);
  await expect(details(page)).toContainText(
    "From Notification API to Notification consumer",
  );
  await details(page).getByLabel("Label").fill("sends urgent requests");
  await details(page).getByLabel("Label").press("Enter");
  await page
    .getByRole("main")
    .getByRole("button", { name: "sends urgent requests" })
    .click();
  await details(page).getByRole("button", { name: "Delete link" }).click();
  await expect(links(page)).toHaveCount(3);
  await undo(page).click();
  await expect(links(page)).toHaveCount(4);
});

test("canvas.EDIT.1: nodes can be connected without a mouse drag", async ({
  page,
}) => {
  await open(page);
  await node(page, "channels").click();
  await details(page).getByLabel("Connect to").selectOption("api");
  await expect(links(page)).toHaveCount(4);
});

test("canvas.EDIT.2: retiring step 2 and adding another produces step 3", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "notifications.QUEUE.2" }).click();
  await details(page).getByRole("button", { name: "Retire step" }).click();
  await expect(details(page)).toContainText("Retired step");
  await node(page, "topic").getByText("Kafka topic").click();
  await expect(details(page)).toContainText("notifications.QUEUE.3");
  await details(page)
    .getByLabel("What the code should do")
    .fill("Compress messages.");
  await details(page).getByRole("button", { name: "Add step" }).click();
  const topic = node(page, "topic");
  await expect(topic).toContainText("notifications.QUEUE.3");
  await expect(topic).not.toContainText("notifications.QUEUE.2");
});

test("canvas.EDIT.2: a step's text can be edited and undone", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "notifications.QUEUE.1" }).click();
  const text = details(page).getByLabel("What the code should do");
  await text.fill("Partition by account.");
  await text.blur();
  await expect(node(page, "topic")).toContainText("Partition by account.");
  await undo(page).click();
  await expect(node(page, "topic")).toContainText("Partition by user ID");
});

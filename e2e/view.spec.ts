import { expect, test } from "@playwright/test";
import { largePlan } from "../tests/largePlan.ts";
import { nodes, open, openPlan, overlaps } from "./helpers.ts";

test("canvas.VIEW.1: the example opens on screen with no overlapping nodes", async ({
  page,
}) => {
  await open(page);
  expect(await overlaps(page)).toEqual([]);
  for (const node of await nodes(page).all()) {
    await expect(node).toBeInViewport({ ratio: 0.99 });
  }
  for (const label of [
    "publishes request",
    "reads in order per user",
    "sends message",
  ]) {
    await expect(page.getByText(label, { exact: true })).toBeVisible();
  }
});

test("canvas.VIEW.1: pan, zoom and fit to screen work", async ({ page }) => {
  await open(page);
  const viewport = page.locator(".react-flow__viewport");
  const transform = () => viewport.evaluate((e) => e.style.transform);
  const start = await transform();
  await page.mouse.move(400, 400);
  await page.mouse.down();
  await page.mouse.move(450, 500, { steps: 5 });
  await page.mouse.up();
  const panned = await transform();
  expect(panned).not.toBe(start);
  await page.getByRole("button", { name: "Zoom Out" }).click();
  await expect.poll(transform).not.toBe(panned);
  await page.getByRole("button", { name: "Fit View" }).click();
  await expect.poll(transform).toBe(start);
});

test("canvas.VIEW.2: collapsed nodes show title, type and step count only", async ({
  page,
}) => {
  await open(page);
  const api = nodes(page).filter({ hasText: "Notification API" });
  await expect(api).toContainText("API · 5 steps");
  await expect(api).not.toContainText("notifications.ACCESS.1");
});

test("canvas.VIEW.2: expanding nodes shows full IDs and hides no other node", async ({
  page,
}) => {
  await open(page);
  for (const name of [
    "Notification API",
    "Kafka topic",
    "Notification consumer",
    "Delivery channels",
  ]) {
    await page.getByRole("button", { name: `Steps of ${name}` }).press("Enter");
    await expect.poll(() => overlaps(page)).toEqual([]);
  }
  await expect(page.locator("[data-step]")).toHaveCount(15);
  await expect(
    nodes(page).getByText("notifications.CHANNEL.2", { exact: true }),
  ).toBeAttached();
});

test("canvas.VIEW.3: a 40-node plan with no positions opens without overlaps", async ({
  page,
}) => {
  await openPlan(page, largePlan(40));
  expect(await overlaps(page)).toEqual([]);
});

test("canvas.VIEW.3: Tidy separates nodes saved on top of each other", async ({
  page,
}) => {
  const plan = largePlan(12);
  plan.layout = Object.fromEntries(
    plan.nodes.map(({ id }, index) => [id, { x: index * 5, y: index * 5 }]),
  );
  await openPlan(page, plan);
  const columns = () =>
    nodes(page).evaluateAll(
      (all) =>
        new Set(all.map((e) => Math.round(e.getBoundingClientRect().x))).size,
    );
  await page.getByRole("button", { name: "Tidy" }).click();
  await expect.poll(columns).toBeGreaterThan(5);
  expect(await overlaps(page)).toEqual([]);
});

test("canvas.HOME.2: the arrow leads back to all plans", async ({ page }) => {
  await open(page);
  const back = page.getByRole("link", { name: "All plans" });
  await expect(back).toHaveAttribute("title", "All plans");
  await back.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("planner");
});

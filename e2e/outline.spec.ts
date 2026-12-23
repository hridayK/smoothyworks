import { expect, type Page, test } from "@playwright/test";
import { largePlan } from "../tests/largePlan.ts";
import { nodes, openPlan } from "./helpers.ts";

/** How far an item is from the middle of the canvas, in pixels. */
async function distanceFromCentre(page: Page, selector: string) {
  const item = await page.locator(selector).boundingBox();
  const canvas = await page.locator("main").boundingBox();
  if (!item || !canvas) return Number.POSITIVE_INFINITY;
  return Math.hypot(
    item.x + item.width / 2 - canvas.x - canvas.width / 2,
    item.y + item.height / 2 - canvas.y - canvas.height / 2,
  );
}

test("canvas.OUTLINE.1: a step in a 40-node plan is found by keyboard alone", async ({
  page,
}) => {
  await openPlan(page, largePlan(40));
  const search = page.getByRole("searchbox");
  for (let i = 0; i < 10; i++) {
    if (await search.evaluate((e) => e === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(search).toBeFocused();
  await page.keyboard.type("PART33.2");
  await page.keyboard.press("Enter");
  const step = '[data-step="large.PART33.2"]';
  await expect.poll(() => distanceFromCentre(page, step)).toBeLessThan(5);
  await expect(page.locator(`${step} button`)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("canvas.OUTLINE.1: arrow keys move through results and Enter opens one", async ({
  page,
}) => {
  await openPlan(page, largePlan(40));
  await page.getByRole("searchbox").fill("component 38");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  const node = '.react-flow__node[data-id="n38"]';
  await expect.poll(() => distanceFromCentre(page, node)).toBeLessThan(5);
  await expect(nodes(page).and(page.locator(".selected"))).toHaveCount(1);
});

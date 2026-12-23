import { expect, type Page } from "@playwright/test";
import type { Plan } from "../packages/schema/src/index.ts";

export const nodes = (page: Page) => page.locator(".react-flow__node");

/** Opens the app and waits until every node has been measured and shown. */
export async function open(page: Page, count = 4) {
  await page.goto("/");
  await expect(nodes(page)).toHaveCount(count);
  await expect(nodes(page).first()).toBeVisible();
}

/** Lists pairs of nodes that cover each other on screen. */
export async function overlaps(page: Page): Promise<string[]> {
  return nodes(page).evaluateAll((elements) => {
    const boxes = elements.map((element) => ({
      id: element.getAttribute("data-id"),
      box: element.getBoundingClientRect(),
    }));
    return boxes.flatMap((a, index) =>
      boxes
        .slice(index + 1)
        .filter(
          (b) =>
            a.box.left < b.box.right &&
            b.box.left < a.box.right &&
            a.box.top < b.box.bottom &&
            b.box.top < a.box.bottom,
        )
        .map((b) => `${a.id} and ${b.id}`),
    );
  });
}

/** Makes the app open this plan in place of the example. */
export async function openPlan(page: Page, plan: Plan) {
  await page.route("**/notifications.json*", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `export default ${JSON.stringify(plan)}`,
    }),
  );
  await open(page, plan.nodes.length);
}

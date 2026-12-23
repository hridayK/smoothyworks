import { expect, type Page } from "@playwright/test";
import example from "../examples/notifications.json" with { type: "json" };
import type { Plan } from "../packages/schema/src/index.ts";

export const nodes = (page: Page) => page.locator(".react-flow__node");

/** Makes an empty project, so tests that run together do not share data. */
export async function newProject(page: Page, name = "Test project") {
  const response = await page.request.post("/api/projects", { data: { name } });
  return (await response.json()).id as string;
}

/** Opens a plan and waits until every node has been measured and shown. */
export async function openPlan(page: Page, plan: Plan) {
  const response = await page.request.post(
    `/api/projects/${await newProject(page)}/import`,
    { data: { file: { plan, comments: [] } } },
  );
  await page.goto(`/plans/${(await response.json()).id}`);
  await shown(page, plan.nodes.length);
}

export async function shown(page: Page, count: number) {
  await expect(nodes(page)).toHaveCount(count);
  await expect(nodes(page).first()).toBeVisible();
}

/** Opens the example in a project of its own. */
export const open = (page: Page) => openPlan(page, example as Plan);

/** Waits until the server has every change. */
export async function saved(page: Page) {
  await expect(page.getByRole("status")).toHaveText("Saved");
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

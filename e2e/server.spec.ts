import { expect, type Page, test } from "@playwright/test";
import example from "../examples/notifications.json" with { type: "json" };
import { newProject, nodes, open, saved, shown } from "./helpers.ts";

const add = (page: Page) =>
  page.getByRole("button", { name: "Add node" }).click();
const title = (page: Page) => page.getByLabel("Title");

test("server.API.1: two tabs cannot silently overwrite each other", async ({
  page,
  context,
}) => {
  await open(page);
  const other = await context.newPage();
  await other.goto(page.url());
  await shown(other, 4);

  await add(page);
  await title(page).fill("From the first tab");
  await title(page).press("Enter");
  await saved(page);

  await add(other);
  await title(other).fill("From the second tab");
  await title(other).press("Enter");
  const alert = other.getByRole("alert");
  await expect(alert).toContainText("changed somewhere else");
  await expect(other.getByRole("status")).toHaveText("Not saved");

  await page.reload();
  await shown(page, 5);
  await expect(nodes(page).last()).toContainText("From the first tab");

  await alert.getByRole("button", { name: "Load the newest" }).click();
  await expect(alert).toHaveCount(0);
  await expect(nodes(other).last()).toContainText("From the first tab");
});

test("server.API.1: a plan is created, submitted, edited and put back", async ({
  page,
}) => {
  const name = `Flow ${Date.now()}`;
  await newProject(page, name);
  await page.goto("/");
  const project = page.getByRole("region", { name });
  await project.getByRole("button", { name: "New plan" }).click();
  await project.getByLabel("Title").fill("Billing and invoices");
  await expect(project.getByLabel("Feature")).toHaveValue(
    "billing-and-invoices",
  );
  await project.getByRole("button", { name: "Create plan" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Billing and invoices",
  );
  await expect(page.getByText("Not submitted yet")).toBeVisible();

  await add(page);
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByText(/^Revision 1/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit" })).toHaveCount(0);

  await add(page);
  await expect(page.getByText(/^Edited since revision 1/)).toBeVisible();
  page.on("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Discard edits" }).click();
  await expect(nodes(page)).toHaveCount(1);
  await expect(page.getByText(/^Revision 1/)).toBeVisible();

  await page.getByRole("link", { name: "All plans" }).click();
  await expect(project.getByRole("link")).toContainText("Revision 1");
});

test("server.API.1: an edit made just before leaving is saved", async ({
  page,
}) => {
  await open(page);
  const url = page.url();
  // A slow save, so coming back always happens before it is done.
  await page.route("**/draft", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await add(page);
  await page.getByRole("link", { name: "All plans" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("planner");
  await page.goBack();
  await shown(page, 5);
  expect(page.url()).toBe(url);
});

test("server.API.1: a slow answer from before an edit is not shown later", async ({
  page,
}) => {
  // The plan is read again once it is open. That answer arrives very late.
  let reads = 0;
  await page.route(/\/api\/plans\/[^/]+$/, async (route) => {
    reads += 1;
    if (reads !== 2) return route.continue();
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 2500));
    await route.fulfill({ response }).catch(() => {}); // No longer wanted.
  });
  await open(page);
  await expect.poll(() => reads).toBe(2);
  await add(page);
  await page.getByRole("link", { name: "All plans" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("planner");
  await page.goBack();
  await shown(page, 5);
});

test("server.API.1: a plan left in the browser by the prototype can be kept", async ({
  page,
}) => {
  await page.addInitScript(
    (saved) => localStorage.setItem("planner.plan", saved),
    JSON.stringify({ plan: example, comments: [] }),
  );
  await page.goto("/");
  const old = page.getByRole("region", { name: "Plan in this browser" });
  const download = page.waitForEvent("download");
  await old.getByRole("button", { name: "Export it" }).click();
  expect((await download).suggestedFilename()).toBe("notifications.json");
});

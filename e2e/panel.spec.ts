import { expect, test } from "@playwright/test";
import { nodes, open, shown } from "./helpers.ts";

test("canvas.PANEL.1: the side panels can be hidden, and stay that way", async ({
  page,
}) => {
  await open(page);
  const outline = page.getByRole("navigation", { name: "Outline" });
  const details = page.getByRole("complementary", { name: "Details" });
  const button = (name: string) => page.getByRole("button", { name });
  const width = async () =>
    (await page.locator(".react-flow").boundingBox())?.width ?? 0;
  const before = await width();

  await nodes(page).first().click();
  await details.getByLabel("New comment").fill("Half written");
  await outline.getByRole("searchbox").fill("retry");
  await button("Hide outline").click();
  await button("Hide side panel").click();
  await expect(outline).toBeHidden();
  await expect(details).toBeHidden();
  expect(await width()).toBeGreaterThan(before + 500);

  await button("Show side panel").click();
  await expect(details.getByLabel("New comment")).toHaveValue("Half written");
  await button("Show outline").click();
  await expect(outline.getByRole("searchbox")).toHaveValue("retry");

  await button("Hide outline").click();
  await button("Hide side panel").click();
  await page.reload();
  await shown(page, 4);
  await expect(outline).toBeHidden();
  await expect(details).toBeHidden();

  // The glossary is in the same panel, so asking for it opens the panel.
  await button("Glossary").click();
  await expect(
    page.getByRole("complementary", { name: "Glossary" }),
  ).toBeVisible();
  await expect(button("Hide side panel")).toBeVisible();
});

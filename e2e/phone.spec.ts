import { expect, test } from "@playwright/test";
import { nodes, open } from "./helpers.ts";

test.use({ viewport: { width: 360, height: 740 }, hasTouch: true });

test("canvas.PHONE.1: a plan can be read, commented on and approved on a phone", async ({
  page,
}) => {
  // A phone opens the app over HTTP, where browsers leave these out.
  await page.addInitScript(() => {
    Object.defineProperty(window, "isSecureContext", { value: false });
    Object.defineProperty(Crypto.prototype, "randomUUID", { value: undefined });
    Object.defineProperty(Crypto.prototype, "subtle", { value: undefined });
    Object.defineProperty(Navigator.prototype, "clipboard", {
      value: undefined,
    });
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const details = page.getByRole("complementary", { name: "Details" });
  await open(page);
  const fits = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

  await expect(details).toBeHidden();
  await nodes(page).first().tap();
  await expect(details).toBeVisible();
  await details.getByLabel("New comment").fill("From my phone");
  await details.getByRole("button", { name: "Comment", exact: true }).tap();
  await expect(details.getByRole("article")).toContainText("From my phone");
  await button("Hide side panel").tap();

  await button("Show outline").tap();
  const outline = page.getByRole("navigation", { name: "Outline" });
  await outline.getByText("notifications.QUEUE.1").tap();
  await expect(outline).toBeHidden();
  await button("Submit").tap();
  await button("Request changes").tap();
  page.on("dialog", (dialog) => dialog.accept());
  await button("Approve").tap();
  await expect(page.getByText("Revision 1, approved")).toBeVisible();
  expect(await fits()).toBe(true);

  await page.goto("/");
  await expect(page.getByText("Tokens can only be made")).toBeVisible();
  expect(await fits()).toBe(true);
});

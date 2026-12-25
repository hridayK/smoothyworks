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
  await expect(button("Request changes")).toBeVisible();
  // The bar holds the title and what to decide. The rest is in a menu.
  const bar = await page.getByRole("banner").boundingBox();
  expect(bar?.height).toBeLessThan(110);
  await expect(button("Glossary")).toBeHidden();
  await button("More").tap();
  await page.getByLabel("Theme").selectOption("Dark");
  await button("Glossary").tap();
  await expect(
    page.getByRole("complementary", { name: "Glossary" }),
  ).toBeVisible();
  await expect(page.getByLabel("Theme")).toBeHidden();
  await button("Hide side panel").tap();
  await button("Request changes").tap();
  page.on("dialog", (dialog) => dialog.accept());
  await button("Approve").tap();
  await expect(page.getByText("Revision 1, approved")).toBeVisible();
  expect(await fits()).toBe(true);

  await page.goto("/");
  await expect(page.getByText("Tokens can only be made")).toBeVisible();
  expect(await fits()).toBe(true);
});

for (const [width, height] of [
  [320, 568],
  [844, 390],
  [820, 1180],
] as const) {
  test(`canvas.PHONE.1: every button can be reached at ${width} by ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    page.on("dialog", (dialog) => dialog.accept());
    const button = (name: string) =>
      page.getByRole("button", { name, exact: true });
    const outside = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("button, input, textarea, select")]
          .filter((element) => !element.closest(".react-flow"))
          .filter((element) => {
            const { left, right, width } = element.getBoundingClientRect();
            return width > 0 && (left < 0 || right > innerWidth);
          })
          .map((element) => element.outerHTML.slice(0, 80)),
      );
    const small = width < 768 || height < 480;

    await open(page);
    expect(await outside()).toEqual([]);
    await button("Submit").tap();
    await nodes(page).first().tap();
    const title = page.getByLabel("Title");
    await title.fill("New API");
    await title.blur(); // An edit is saved when the box is left.
    if (small) {
      await expect(title).toHaveCSS("font-size", "16px");
      await expect(button("Show outline")).toBeHidden();
    }
    expect(await outside()).toEqual([]);
    if (small) await button("Hide side panel").tap();
    const more = async () => {
      if (small) await button("More").tap();
    };
    await more();
    await expect(button("Discard edits")).toBeVisible();
    expect(await outside()).toEqual([]);
    await button("Show text").tap();
    if (small) await expect(button("Discard edits")).toBeHidden();
    expect(await outside()).toEqual([]);
    await button("Show graph").tap();
    await more();
    await button("Compare").tap();
    await expect(page.getByText("1 change", { exact: true })).toBeVisible();
    expect(await outside()).toEqual([]);
    await page.goto("/");
    await button("New plan").first().tap();
    expect(await outside()).toEqual([]);
  });
}

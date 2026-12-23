import { expect, test } from "@playwright/test";
import { newToken } from "./signIn.ts";

test.use({ storageState: { cookies: [], origins: [] } });

test("auth.PERSON.1: the link signs a browser in, and works once", async ({
  page,
  baseURL,
  browser,
}) => {
  await page.goto("/");
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveText("Sign in from the terminal");

  const link = `/sign-in#${await newToken(baseURL ?? "")}`;
  await page.goto(link);
  await expect(heading).toHaveText("planner");
  expect(new URL(page.url()).pathname).toBe("/");
  expect(await page.evaluate(() => document.cookie)).toBe("");
  await page.reload();
  await expect(heading).toHaveText("planner");

  const other = await browser.newContext({
    storageState: { cookies: [], origins: [] },
  });
  const second = await other.newPage();
  await second.goto(link);
  await expect(second.getByRole("alert")).toContainText("already used");
  await other.close();
});

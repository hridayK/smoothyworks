import { expect, test } from "@playwright/test";
import { nodes, open } from "./helpers.ts";

test("privacy.NETWORK.1: no page asks an outside address for anything", async ({
  page,
  context,
  baseURL,
}) => {
  const asked: string[] = [];
  context.on("request", (request) => asked.push(request.url()));
  page.on("websocket", (socket) => asked.push(socket.url()));
  await page.goto("/sign-in");
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("planner");
  await open(page);
  for (const theme of ["dark", "contrast", "light"]) {
    await page.getByRole("combobox", { name: "Theme" }).selectOption(theme);
  }
  await nodes(page).first().click();
  await page.getByRole("button", { name: "Glossary" }).click();
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByRole("button", { name: "Approve" })).toBeVisible();
  await page.getByRole("button", { name: "Show text" }).click();
  await page.waitForLoadState("networkidle");

  const local = /^(data|blob):/;
  const outside = asked.filter(
    (url) => !local.test(url) && new URL(url).origin !== baseURL,
  );
  expect(asked.length).toBeGreaterThan(5);
  expect(outside).toEqual([]);
});

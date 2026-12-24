import { expect, test } from "@playwright/test";

test("auth.AGENT.3: a token is made, shown once and revoked in the browser", async ({
  page,
  baseURL,
}) => {
  const name = `Agent ${Date.now()}`;
  await page.goto("/");
  const section = page.getByRole("region", { name: "Agent tokens" });
  await section.getByLabel("Token name").fill(name);
  await section.getByRole("button", { name: "Create token" }).click();
  const shown = section.locator("pre");
  await expect(shown).toContainText("PLANNER_TOKEN");
  const token = (await shown.textContent())?.match(/planner_[\w-]+/)?.[0];
  const status = async () =>
    (
      await fetch(`${baseURL}/api/projects`, {
        headers: { authorization: `Bearer ${token}` },
      })
    ).status;
  expect(await status()).toBe(200);

  await page.reload();
  await expect(section.getByText(name)).toBeVisible();
  await expect(shown).toHaveCount(0);
  page.on("dialog", (dialog) => dialog.accept());
  await section.getByRole("button", { name: `Revoke ${name}` }).click();
  await expect(section.getByText(name)).toHaveCount(0);
  expect(await status()).toBe(401);
});

import { expect, test } from "@playwright/test";
import { newProject, shown } from "./helpers.ts";

test("plan.REMOVE.1, canvas.HOME.1: the example is deleted, or archived and restored after approval", async ({
  page,
}) => {
  const name = `Remove ${Date.now()}`;
  await newProject(page, name);
  await page.goto("/");
  const project = page.getByRole("region", { name });
  const button = (label: string) =>
    project.getByRole("button", { name: `${label} Notification system` });
  const addExample = async () => {
    await project
      .getByLabel("Plan file")
      .setInputFiles("examples/notifications.json");
    await shown(page, 4);
  };
  let answer = false;
  page.on("dialog", (dialog) => (answer ? dialog.accept() : dialog.dismiss()));

  await addExample();
  await page.getByRole("link", { name: "All plans" }).click();
  await button("Delete").click();
  await expect(project.getByRole("link")).toHaveCount(1);
  answer = true;
  await button("Delete").click();
  await expect(project.getByText("No plans yet.")).toBeVisible();
  await expect(project.getByRole("button", { name: /example/i })).toHaveCount(
    0,
  );

  await addExample();
  await page.getByRole("button", { name: "Submit" }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Revision 1, approved by You")).toBeVisible();
  await page.getByRole("link", { name: "All plans" }).click();
  await button("Archive").click();
  await expect(project.getByRole("link")).toHaveCount(0);
  await project.getByText("Archived (1)").click();
  await button("Restore").click();
  await expect(project.getByRole("link")).toContainText("Revision 1");
  await expect(project.getByText("Archived (1)")).toHaveCount(0);
});

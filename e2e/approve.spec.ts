import { expect, type Page, test } from "@playwright/test";
import { nodes, open } from "./helpers.ts";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

test("approve.SIGN.1: a revision is approved after a warning, and new edits need a new one", async ({
  page,
}) => {
  await open(page);
  await nodes(page).first().click();
  await page.getByLabel("New comment").fill("Is this public?");
  await button(page, "Comment").click();
  await expect(page.getByRole("img", { name: "1 open comment" })).toBeVisible();
  await expect(button(page, "Approve")).toHaveCount(0);
  await button(page, "Submit").click();
  await expect(page.getByText("Revision 1, not approved")).toBeVisible();

  const questions: string[] = [];
  let answer = false;
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    return answer ? dialog.accept() : dialog.dismiss();
  });
  await button(page, "Approve").click();
  await expect(page.getByText("Revision 1, not approved")).toBeVisible();
  answer = true;
  await button(page, "Approve").click();
  await expect(page.getByText("Revision 1, approved by You")).toBeVisible();
  expect(questions[0]).toContain("1 comment is still open");
  await expect(button(page, "Approve")).toHaveCount(0);

  await button(page, "Add node").click();
  await expect(page.getByText("Edited since revision 1")).toBeVisible();
  await button(page, "Submit").click();
  await expect(page.getByText("Revision 2, not approved")).toBeVisible();
});

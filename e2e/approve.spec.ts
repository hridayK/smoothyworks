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
  await expect.poll(() => questions.length).toBe(1);
  await expect(button(page, "Approve")).toBeEnabled();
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

test("approve.DIFF.1: comparing marks what was added, removed and changed", async ({
  page,
}) => {
  await open(page);
  await button(page, "Submit").click();
  await expect(button(page, "Compare")).toBeDisabled();

  const details = page.getByRole("complementary", { name: "Details" });
  const outline = page.getByRole("navigation", { name: "Outline" });
  await outline.getByRole("button", { name: "notifications.QUEUE.1" }).click();
  await details.getByLabel("What the code should do").fill("New words.");
  await details.getByLabel("What the code should do").blur();
  await outline.getByRole("button", { name: "notifications.QUEUE.2" }).click();
  await button(page, "Retire step").click();
  await button(page, "Add node").click();
  await details.getByLabel("Title").fill("Audit log");
  await details.getByLabel("Title").press("Enter");
  const node = (id: string) =>
    page.locator(`.react-flow__node[data-id="${id}"]`);
  await node("channels").click();
  await page.keyboard.press("Delete");
  await button(page, "Compare").click();

  const step = (id: string) => page.locator(`[data-step="${id}"]`);
  await expect(step("notifications.QUEUE.1")).toContainText("Changed");
  await expect(step("notifications.QUEUE.2")).toContainText("Removed");
  await expect(node("channels")).toContainText("Removed");
  await expect(nodes(page).filter({ hasText: "Audit log" })).toContainText(
    "Added",
  );
  const changes = page.getByRole("complementary", { name: "Changes" });
  const renamed = changes
    .getByRole("listitem")
    .filter({ hasText: "notifications.QUEUE.1" });
  await expect(renamed).toHaveCount(1);
  await expect(renamed.locator("del")).toContainText("Partition by user ID");
  await expect(renamed.locator("ins")).toHaveText("New words.");

  await page.keyboard.press("Control+z");
  await expect(node("channels")).toContainText("Removed");
  await page
    .getByRole("combobox", { name: "To", exact: true })
    .selectOption("Revision 1");
  await expect(changes).toContainText("Both versions say the same.");
  await button(page, "Compare").click();
  await expect(node("channels")).toHaveCount(0);
});

test("approve.REQUEST.1: changes are requested, withdrawn and answered with a new revision", async ({
  page,
}) => {
  await open(page);
  await button(page, "Submit").click();
  const ask = async (text: string) => {
    await button(page, "Request changes").click();
    await page.getByLabel("What should change in revision 1?").fill(text);
    await button(page, "Send request").click();
  };
  await ask("Use email only.");
  await expect(page.getByText("Revision 1, changes requested")).toBeVisible();
  const banner = page.getByRole("region", { name: "Changes requested" });
  await expect(banner).toContainText("Use email only.");
  await expect(button(page, "Approve")).toHaveCount(0);

  await banner.getByRole("button", { name: "Withdraw" }).click();
  await expect(button(page, "Approve")).toBeVisible();
  await ask("Use push only.");
  await expect(banner).toContainText("Use push only.");

  await button(page, "Add node").click();
  await button(page, "Submit").click();
  await expect(page.getByText("Revision 2, not approved")).toBeVisible();
  await expect(banner).toHaveCount(0);
  await expect(button(page, "Approve")).toBeVisible();
  await page.locator(".react-flow__pane").click({ position: { x: 5, y: 300 } });
  await expect(
    page.getByRole("region", { name: "Requested changes" }),
  ).toContainText("Use push only.");
});

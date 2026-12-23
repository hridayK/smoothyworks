import { expect, type Page, test } from "@playwright/test";
import { nodes, open } from "./helpers.ts";
import { callTool } from "./signIn.ts";

const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Glossary" });

async function add(page: Page, term: string, meaning: string, others = "") {
  await panel(page).getByRole("button", { name: "Add term" }).click();
  const form = panel(page).getByRole("form", { name: "New term" });
  await form.getByLabel("Term", { exact: true }).fill(term);
  await form.getByLabel("Meaning").fill(meaning);
  await form.getByLabel("Other names").fill(others);
  await form.getByRole("button", { name: "Add" }).click();
}

test("glossary.VIEW.1: a meaning can be read by keyboard alone", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Glossary" }).click();
  await add(page, "Partition", "One ordered part of a topic.");
  await expect(panel(page)).toContainText("One ordered part of a topic.");

  const topic = nodes(page).filter({ hasText: "Kafka topic" });
  await topic.getByRole("button", { name: "Steps of" }).press("Enter");
  const word = topic.getByRole("button", { name: "Partition", exact: true });
  await expect(word).toBeVisible();
  for (let i = 0; i < 10; i++) {
    if (await word.evaluate((e) => e === document.activeElement)) break;
    await page.keyboard.press("Tab");
  }
  await expect(word).toBeFocused();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("One ordered part of a topic.");
  await expect(word).toHaveAccessibleDescription(/One ordered part/);
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  await expect(topic).toBeVisible();
});

test("glossary.VIEW.1: decisions explain terms on hover, and the pointer can reach the meaning", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Glossary" }).click();
  await add(page, "Apache Kafka", "Stores messages in order.", "Kafka");
  await expect(panel(page)).toContainText("Also: Kafka");
  await page.getByRole("button", { name: "Glossary" }).click();
  await page
    .getByRole("complementary", { name: "Details" })
    .getByRole("button", { name: "Kafka", exact: true })
    .first()
    .hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("Stores messages in order.");
  await tip.hover();
  await page.waitForTimeout(300);
  await expect(tip).toBeVisible();
  await page.mouse.move(700, 5);
  await expect(tip).toHaveCount(0);
});

test("glossary.VIEW.1: terms can be searched, edited and deleted", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Glossary" }).click();
  await add(page, "Topic", "A stream of messages.");
  await expect(panel(page)).toContainText("A stream of messages.");
  await add(page, "Retry", "Another attempt.");
  await expect(panel(page)).toContainText("Another attempt.");
  await add(page, "topic", "Something else.");
  await expect(page.getByRole("alert")).toContainText(
    '"topic" is already in the glossary.',
  );
  await panel(page).getByRole("button", { name: "Cancel" }).click();

  await panel(page).getByRole("searchbox").fill("stream");
  await expect(panel(page).getByRole("listitem")).toHaveCount(1);
  await panel(page).getByRole("button", { name: "Edit Topic" }).click();
  await panel(page).getByLabel("Meaning").fill("An ordered stream.");
  await panel(page).getByRole("button", { name: "Save" }).click();
  await panel(page).getByRole("button", { name: "Edit Topic" }).click();
  await expect(
    panel(page).getByRole("region", { name: "Earlier meanings" }),
  ).toContainText("A stream of messages.");

  page.on("dialog", (dialog) => dialog.accept());
  await panel(page).getByRole("button", { name: "Delete" }).click();
  await expect(panel(page)).toContainText("Nothing matches this search.");
});

test("glossary.AGENT.1: a suggestion explains nothing until it is accepted", async ({
  page,
  baseURL,
}) => {
  await open(page);
  const id = page.url().split("/").pop();
  const view = await (await page.request.get(`/api/plans/${id}`)).json();
  const suggest = (term: string, meaning: string) =>
    callTool(baseURL ?? "", "suggest_term", {
      projectId: view.project.id,
      term,
      meaning,
    });
  await suggest("Kafka", "Stores messages in order.");
  await suggest("Queue", "A list.");
  await page.reload();

  const word = page
    .getByRole("complementary", { name: "Details" })
    .getByRole("button", { name: "Kafka", exact: true });
  const button = page.getByRole("button", { name: "Glossary, 2 suggested" });
  await expect(button).toBeVisible();
  await expect(word).toHaveCount(0);
  await button.click();
  const waiting = panel(page).getByRole("region", { name: "Suggested terms" });
  await expect(waiting).toContainText("From Claude Code");
  await waiting.getByRole("button", { name: "Dismiss Queue" }).click();
  await expect(waiting).not.toContainText("A list.");
  await waiting.getByRole("button", { name: "Accept Kafka" }).click();
  await expect(waiting).toHaveCount(0);
  await expect(panel(page)).toContainText("Stores messages in order.");
  await page.getByRole("button", { name: "Glossary" }).click();
  await expect(word.first()).toBeVisible();
});

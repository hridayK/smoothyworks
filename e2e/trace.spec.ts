import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import example from "../examples/notifications.json" with { type: "json" };
import { newProject, shown } from "./helpers.ts";
import { connectFolder } from "./signIn.ts";

let root: string;
test.beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "planner-traced-"));
  execFileSync("git", ["init", "-q", root]);
});
test.afterEach(() => rm(root, { recursive: true, force: true }));

const put = (path: string, text: string) => writeFile(join(root, path), text);

test("trace.VIEW.1: the example shows all five states, with links to the code", async ({
  page,
  baseURL,
}) => {
  const project = await newProject(page);
  const testReports = ["junit.xml"];
  await put("planner.json", JSON.stringify({ project, testReports }));
  await connectFolder(baseURL ?? "", project, root);
  const imported = await page.request.post(`/api/projects/${project}/import`, {
    data: { file: { plan: example, comments: [] } },
  });
  await page.goto(`/plans/${(await imported.json()).id}`);
  await shown(page, example.nodes.length);
  await page.getByRole("button", { name: "Submit" }).click();
  await page.getByRole("button", { name: "Approve" }).click();
  const about = page.getByRole("region", { name: "Repository" });
  await expect(about).toContainText("Revision 1 is saved there.");
  expect(
    await readFile(join(root, ".plans", "notifications.yaml"), "utf8"),
  ).toContain("signature:");

  const id = (name: string) => `notifications.${name}`;
  const code = (name: string, body: string) =>
    `// ${id(name)}\nexport const step = () => ${body};\n`;
  await put("accepted.ts", code("ACCESS.1", "1"));
  await put("changed.ts", code("ACCESS.2", "2"));
  await put("tested.ts", code("PUBLISH.1", "3"));
  await put("tagged.ts", code("PUBLISH.2", "{}"));
  const passed = `<testcase name="${id("PUBLISH.1")}: works"/>`;
  await put("junit.xml", `<testsuites>${passed}</testsuites>`);
  await page.reload();
  await shown(page, example.nodes.length);

  const outline = page.getByRole("navigation", { name: "Outline" });
  const built = page.getByRole("region", { name: "Code" });
  for (const name of ["ACCESS.1", "ACCESS.2"]) {
    await outline.getByRole("button", { name: id(name) }).click();
    await built.getByRole("button", { name: "Accept this code" }).click();
    await expect(built).toContainText("Accepted");
  }
  await put("changed.ts", code("ACCESS.2", "20"));
  await page.reload();
  await shown(page, example.nodes.length);
  const states = {
    "ACCESS.1": "Accepted",
    "ACCESS.2": "Needs review",
    "PUBLISH.1": "Tested",
    "PUBLISH.2": "Tagged",
    "PUBLISH.3": "Planned",
  };
  for (const [name, state] of Object.entries(states)) {
    await outline.getByRole("button", { name: id(name) }).click();
    await expect(page.locator(`[data-step="${id(name)}"]`)).toContainText(
      state,
    );
    await expect(built).toContainText(state);
  }
  await outline.getByRole("button", { name: id("ACCESS.2") }).click();
  await expect(built).toContainText("() => 20");
  await expect(
    built.getByRole("link", { name: "changed.ts:1" }),
  ).toHaveAttribute("href", /^vscode:\/\/file\/.+\/changed\.ts:1$/);
});

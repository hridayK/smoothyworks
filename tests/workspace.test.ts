import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { PRODUCT_NAME } from "../packages/schema/src/index.ts";

type Manifest = { name: string; dependencies?: Record<string, string> };

const root = new URL("../", import.meta.url);

function manifest(folder: string): Manifest {
  const file = new URL(`packages/${folder}/package.json`, root);
  return JSON.parse(readFileSync(file, "utf8"));
}

test("setup.REPO.1: the workspace has the four planned packages", () => {
  const folders = readdirSync(new URL("packages/", root)).sort();
  expect(folders).toEqual(["cli", "schema", "server", "web"]);
});

test("setup.REPO.1: package names follow the product name constant", () => {
  expect(manifest("cli").name).toBe(PRODUCT_NAME);
  for (const folder of ["schema", "server", "web"]) {
    expect(manifest(folder).name).toBe(`@${PRODUCT_NAME}/${folder}`);
  }
});

test("setup.REPO.1: packages respect the dependency rules", () => {
  const internal = (folder: string) =>
    Object.keys(manifest(folder).dependencies ?? {}).filter(
      (name) => name === PRODUCT_NAME || name.startsWith(`@${PRODUCT_NAME}/`),
    );
  expect(internal("schema")).toEqual([]);
  expect(internal("web")).not.toContain(`@${PRODUCT_NAME}/server`);
});

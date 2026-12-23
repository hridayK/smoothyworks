import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, expect, test } from "vitest";
import { publicAddress, visibilityOf } from "./git.ts";
import { readReport } from "./junit.ts";
import { idsIn, scanReferences, scanText } from "./scan.ts";

const run = promisify(execFile);
let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "planner-scan-"));
  await run("git", ["init", "-q", "-b", "main", root]);
});
afterAll(() => rm(root, { recursive: true, force: true, maxRetries: 5 }));

async function put(path: string, text: string) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), text);
}

const ids = async (path: string, text: string) =>
  (await scanText(path, text)).map(({ id, line }) => `${id}:${line}`);
/** The fingerprint of the code after the first ID. */
const print = async (text: string, path = "a.ts") => {
  const [first] = await scanText(path, text);
  return first?.block?.fingerprint;
};
const empty = async (text: string, path = "a.ts") =>
  (await scanText(path, text))[0]?.block?.empty;

test("trace.SCAN.1: a file that uses an ID three times gives three results", async () => {
  await put(
    "src/a.ts",
    `// pay.API.1
export const a = 1;
/* pay.API.1 and pay.API.2 */
export const b = 2;

export const c = 3; // pay.API.1
`,
  );
  const found = await scanReferences(root, ["pay"]);
  expect(
    found.filter(({ id }) => id === "pay.API.1").map(({ line }) => line),
  ).toEqual([1, 3, 6]);
  expect(found.filter(({ id }) => id === "pay.API.2")).toHaveLength(1);
  expect(found[2]?.block?.lines).toEqual([6, 6]);
  expect(await scanReferences(root, ["other"])).toEqual([]);
});

test("trace.SCAN.2: only comments and test names in code that Git keeps count", async () => {
  await put(".gitignore", "built/\n");
  await put("notes.md", "// ship.API.1\n");
  await put("data.json", '{ "a": "// ship.API.1" }\n');
  await put("built/a.ts", "// ship.API.1\nexport const a = 1;\n");
  await put("node_modules/x/a.js", "// ship.API.1\nexport const a = 1;\n");
  await put(
    "src/ship.ts",
    'const a = "ship.API.1";\nconst b = `// ship.API.1`;\ncall("ship.API.1");\n',
  );
  expect(await scanReferences(root, ["ship"])).toEqual([]);
  await put(
    "src/ship.test.ts",
    `test("ship.API.1: works", () => {});
describe.each([1])("ship.API.2", () => { it(\`ship.API.3\`, () => {}); });
expect("ship.API.4");
`,
  );
  const found = await scanReferences(root, ["ship"]);
  expect(found.map(({ id, kind, isTest }) => [id, kind, isTest])).toEqual([
    ["ship.API.1", "test", true],
    ["ship.API.2", "test", true],
    ["ship.API.3", "test", true],
  ]);
});

test("trace.SCAN.2: other languages are read by their comments", async () => {
  expect(
    await ids("a.go", '// pay.API.1\nfunc a() {}\nx := "// pay.API.2"\n'),
  ).toEqual(["pay.API.1:1"]);
  expect(await ids("a.rb", "# pay.API.1\ndef a\nend\n")).toEqual([
    "pay.API.1:1",
  ]);
  expect(await ids("a.sql", "-- pay.API.1\nSELECT '-- pay.API.2';")).toEqual([
    "pay.API.1:1",
  ]);
  expect(
    await ids("a_test.go", 't.Run("pay.API.1", f)\nx := "pay.API.2"\n'),
  ).toEqual(["pay.API.1:1"]);
  expect(await ids("a.rs", "// It's pay.API.1\n// pay.API.2")).toEqual([
    "pay.API.1:1",
    "pay.API.2:2",
  ]);
  expect(await ids("a.vue", "<!-- pay.API.1 -->\n<p>pay.API.2</p>")).toEqual([
    "pay.API.1:1",
  ]);
});

test("trace.SCAN.1: an ID ends where it ends", () => {
  const found = (words: string) => idsIn(words).map(({ id }) => id);
  expect(found("See pay.API.1.")).toEqual(["pay.API.1"]);
  expect(found("pay.API.12, my-pay.A_B.3: x")).toEqual([
    "pay.API.12",
    "my-pay.A_B.3",
  ]);
  for (const other of [
    "pay.API.0",
    "pay.api.1",
    "Pay.API.1",
    "pay.API.1.2",
    "x.pay.API.1",
    "pay.API.1a",
  ]) {
    expect(found(other)).toEqual([]);
  }
  expect(found("test_sends_my_pay_API_1")).toContain("my-pay.API.1");
});

const code = `// pay.API.1
export async function send(message: string, tries = 3) {
  // Try again.
  if (tries > 0) {
    log('sending', [message, tries]);
    count += 1;
  }
  return message;
}
`;

test("trace.PRINT.1: moving or reformatting a block keeps its fingerprint", async () => {
  const before = await print(code);
  expect(before).toMatch(/^[0-9a-f]{32}$/);
  const same = [
    `import x from "y";\n\n\n${code}\nconst after = 1;`,
    code.replaceAll("\n", "\r\n"),
    code.replaceAll("  ", "\t\t"),
    code.replace("// Try again.", "/* Other words. */"),
    code.replaceAll(";", ""),
    code.replaceAll("'", '"'),
    code.replace("[message, tries]", "[\n      message,\n      tries,\n    ]"),
    code.replace("return message", "return (message)"),
    code.replace("// pay.API.1", "// pay.API.1\n// More words."),
  ];
  for (const text of same) expect(await print(text)).toBe(before);
});

test("trace.PRINT.1: changing the logic changes the fingerprint", async () => {
  const before = await print(code);
  const different = [
    code.replace("tries > 0", "tries > 1"),
    code.replace("tries > 0", "tries >= 0"),
    code.replace("'sending'", "'sent'"),
    code.replace("async ", ""),
    // The line moves out of the "if".
    code.replace("    count += 1;\n  }", "  }\n  count += 1;"),
  ];
  for (const text of different) expect(await print(text)).not.toBe(before);
  // What comes after the block is not part of it.
  expect(await print(`${code}export const other = 5;`)).toBe(before);
});

test("trace.PRINT.1: Python, JSX and other languages have fingerprints too", async () => {
  const python =
    "# pay.API.1\n@route\ndef send(a):\n    if a:\n        go()\n    end()\n";
  const first = await print(python, "a.py");
  expect(await print(`x = 1\n\n${python}`, "a.py")).toBe(first);
  expect(await print(python.replaceAll("    ", "  "), "a.py")).toBe(first);
  expect(
    await print(python.replace("    end", "        end"), "a.py"),
  ).not.toBe(first);

  const jsx = (text: string) =>
    `const a = <p>{/* pay.API.1 */}<b>${text}</b></p>;`;
  expect(await print(jsx("Hi"), "a.tsx")).toBe(
    await print(jsx("\n Hi\n"), "a.tsx"),
  );
  expect(await print(jsx("Hi"), "a.tsx")).not.toBe(
    await print(jsx("Ho"), "a.tsx"),
  );

  const go =
    "// pay.API.1\nfunc Send(a int) {\n\tgo(a)\n}\n\nfunc Other() {}\n";
  const block = await print(go, "a.go");
  expect(await print(go.replace("\tgo", "    go"), "a.go")).toBe(block);
  expect(await print(go.replace("Other", "Another"), "a.go")).toBe(block);
  expect(await print(go.replace("go(a)", "go(b)"), "a.go")).not.toBe(block);
});

test("trace.STATE.1: a function with nothing in it is empty", async () => {
  for (const text of [
    "// pay.API.1\nfunction a() {}",
    "// pay.API.1\nexport const a = async () => {\n  // To do.\n};",
    "// pay.API.1\nexport default class A {}",
    "class A {\n  // pay.API.1\n  send() {}\n}",
  ]) {
    expect(await empty(text)).toBe(true);
  }
  expect(
    await empty("# pay.API.1\ndef a():\n    '''Doc'''\n    pass", "a.py"),
  ).toBe(true);
  expect(await empty("// pay.API.1\nfunc a() {\n}\n", "a.go")).toBe(true);
  expect(await empty("// pay.API.1\nfunction a() { go(); }")).toBe(false);
  expect(await empty("// pay.API.1\nconst a = () => 1;")).toBe(false);
  expect(await empty("// pay.API.1\nconst a = {};")).toBe(false);
  expect((await scanText("a.ts", "// pay.API.1\n"))[0]?.block).toBeNull();
});

test("trace.STATE.1: a JUnit report says which tests passed", () => {
  const report = `<?xml version="1.0"?>
<testsuites><testsuite name="a">
<testcase classname="a.test.ts" name="pay &gt; pay.API.1: it&#39;s &quot;ok&quot;" time="1"/>
<testcase name='pay.API.2: fails'><failure message="x > y">no</failure></testcase>
<testcase name="pay.API.3"><skipped/></testcase>
<testcase name="pay.API.4"><system-out><![CDATA[<failure></testcase>]]></system-out></testcase>
<testcase name="test_pay_API_5[a-b]"></testcase>
</testsuite></testsuites>`;
  expect(
    readReport(report).map(({ ids, outcome }) => [ids.join(), outcome]),
  ).toEqual([
    ["pay.API.1", "passed"],
    ["pay.API.2", "failed"],
    ["pay.API.3", "skipped"],
    ["pay.API.4", "passed"],
    ["pay.API.5", "passed"],
  ]);
  expect(readReport(report)[0]?.name).toBe(`pay > pay.API.1: it's "ok"`);
  expect(() => readReport("{}")).toThrow("not in the JUnit format");
});

test("trace.EXPORT.1: a remote is only looked up by its public address", async () => {
  expect(publicAddress("git@github.com:me/shop.git")).toBe(
    "https://github.com/me/shop.git",
  );
  expect(publicAddress("ssh://git@host.example:22/me/shop.git")).toBe(
    "https://host.example/me/shop.git",
  );
  expect(publicAddress("https://me:secret@host.example/shop.git")).toBe(
    "https://host.example/shop.git",
  );
  expect(publicAddress("C:/work/shop.git")).toBeNull();
  expect(publicAddress("/work/shop.git")).toBeNull();
  expect(await visibilityOf(root)).toBe("local");
  await run("git", [
    "-C",
    root,
    "remote",
    "add",
    "origin",
    "https://127.0.0.1:9/x",
  ]);
  expect(await visibilityOf(root)).toBe("unknown");
});

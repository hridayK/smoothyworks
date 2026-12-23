import { idsIn } from "./scan.ts";

export type TestResult = {
  name: string;
  outcome: "passed" | "failed" | "skipped";
  ids: string[];
};

const ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};
const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, name: string) => {
    if (!name.startsWith("#")) return ENTITIES[name] ?? whole;
    const code = /^#x/i.test(name)
      ? Number.parseInt(name.slice(2), 16)
      : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

// trace.STATE.1
/** Reads the tests in a JUnit report, which most test tools can write. */
export function readReport(xml: string): TestResult[] {
  // Output of a test can hold anything, even words that look like a result.
  const text = xml
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  if (!/<testsuites?\b/.test(text)) {
    throw new Error("The test report is not in the JUnit format.");
  }
  const cases = text.matchAll(
    /<testcase\b((?:"[^"]*"|'[^']*'|[^>"'])*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g,
  );
  return [...cases].map(([, attributes = "", inside = ""]) => {
    const found = attributes.match(
      /(?:^|\s)name\s*=\s*(?:"([^"]*)"|'([^']*)')/,
    );
    const name = decode(found?.[1] ?? found?.[2] ?? "");
    let outcome: TestResult["outcome"] = "passed";
    if (/<(failure|error)\b/.test(inside)) outcome = "failed";
    else if (/<skipped\b/.test(inside)) outcome = "skipped";
    return { name, outcome, ids: idsIn(name).map(({ id }) => id) };
  });
}

import { type Block, hash, type Place } from "./code.ts";

/** How comments look in languages that are read without a grammar. */
type Comments = { line: string[]; block: [string, string][] };

const slashes: Comments = { line: ["//"], block: [["/*", "*/"]] };
const hashes: Comments = { line: ["#"], block: [] };
const markup: Comments = {
  line: ["//"],
  block: [
    ["<!--", "-->"],
    ["/*", "*/"],
  ],
};
const dashes: Comments = { line: ["--"], block: [["/*", "*/"]] };

const LANGUAGES: Record<string, Comments> = {
  ...Object.fromEntries(
    "c h cc cpp hpp cs java kt kts go rs swift scala dart groovy m mm proto zig"
      .split(" ")
      .map((name) => [name, slashes]),
  ),
  ...Object.fromEntries(
    "rb sh bash zsh pl r ex exs tf jl ps1"
      .split(" ")
      .map((name) => [name, hashes]),
  ),
  php: { line: ["//", "#"], block: [["/*", "*/"]] },
  css: { line: [], block: [["/*", "*/"]] },
  scss: slashes,
  less: slashes,
  html: { line: [], block: [["<!--", "-->"]] },
  vue: markup,
  svelte: markup,
  astro: markup,
  sql: dashes,
  lua: { line: ["--"], block: [["--[[", "]]"]] },
  hs: { line: ["--"], block: [["{-", "-}"]] },
};
export const isKnown = (extension: string) => extension in LANGUAGES;

const NAMES_A_TEST =
  /\b(test|it|describe|context|scenario|should|run|DisplayName)\b[^"'`\n]*$/i;

/**
 * Finds comments, and test names in test files, by looking at the text alone.
 * The code a comment is about ends at the next blank line.
 */
export function readLines(
  text: string,
  extension: string,
  isTest: boolean,
): Place[] {
  const comments = LANGUAGES[extension];
  if (!comments) return [];
  const found: { kind: Place["kind"]; start: number; end: number }[] = [];
  let at = 0;
  while (at < text.length) {
    const block = comments.block.find(([open]) => text.startsWith(open, at));
    if (block) {
      const [open, close] = block;
      const end = text.indexOf(close, at + open.length);
      const stop = end < 0 ? text.length : end + close.length;
      found.push({ kind: "comment", start: at, end: stop });
      at = stop;
      continue;
    }
    if (comments.line.some((open) => text.startsWith(open, at))) {
      const end = text.indexOf("\n", at);
      const stop = end < 0 ? text.length : end;
      found.push({ kind: "comment", start: at, end: stop });
      at = stop;
      continue;
    }
    const quote = text[at];
    if (quote === '"' || quote === "'" || quote === "`") {
      const stop = endOfString(text, at, quote);
      const before = text.slice(text.lastIndexOf("\n", at - 1) + 1, at);
      if (isTest && stop > at + 1 && NAMES_A_TEST.test(before)) {
        found.push({ kind: "test", start: at, end: stop });
      }
      at = Math.max(stop, at + 1);
      continue;
    }
    at += 1;
  }
  const code = withoutComments(text, found);
  return found.map(({ kind, start, end }) => ({
    kind,
    text: text.slice(start, end),
    index: start,
    block: blockFrom(code, start, end),
  }));
}

/** Where a string ends. An apostrophe with no partner is not a string. */
function endOfString(text: string, start: number, quote: string): number {
  for (let at = start + 1; at < text.length; at += 1) {
    if (text[at] === "\\") at += 1;
    else if (text[at] === quote) return at + 1;
    else if (text[at] === "\n" && quote !== "`") break;
  }
  return start + 1;
}

/** The same text with spaces in place of comments, so places stay the same. */
function withoutComments(
  text: string,
  found: { kind: string; start: number; end: number }[],
): string {
  let code = "";
  let at = 0;
  for (const { kind, start, end } of found) {
    if (kind !== "comment") continue;
    code += text.slice(at, start);
    code += text.slice(start, end).replace(/[^\n]/g, "\0");
    at = end;
  }
  return code + text.slice(at);
}

function blockFrom(code: string, start: number, end: number): Block | null {
  const lineStart = code.lastIndexOf("\n", start - 1) + 1;
  const all = code.slice(lineStart).split("\n");
  const shared = code.slice(lineStart, end).replaceAll("\0", "").trim();
  const first = code.slice(0, lineStart).split("\n").length;
  // Lines with only a comment are neither code nor blank.
  const meaning = (line: string) => line.replaceAll("\0", "").trim();
  const isBlank = (line: string) => line.trim() === "" && !line.includes("\0");
  let from = 0;
  while (from < all.length && meaning(all[from] ?? "") === "") {
    if (isBlank(all[from] ?? "")) return null;
    from += 1;
  }
  if (from >= all.length) return null;
  let to = from;
  if (!shared) {
    while (to + 1 < all.length && !isBlank(all[to + 1] ?? "")) to += 1;
  }
  const lines = all.slice(from, to + 1).map(meaning);
  const text = lines.join(" ").replace(/\s+/g, " ").trim();
  return {
    fingerprint: hash(text.replace(/\s*([^\w\s])\s*/g, "$1")),
    empty: /^[^{}]*\{\s*\}\s*;?$/.test(text),
    lines: [first + from, first + to],
  };
}

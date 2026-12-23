import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { Language, type Node, Parser } from "web-tree-sitter";

/** A place where an ID can count: a comment, or the name of a test. */
export type Place = {
  kind: "comment" | "test";
  text: string;
  /** Where the text starts in the file. */
  index: number;
  block: Block | null;
};
export type Block = {
  /** The same for code that does the same, wherever and however it is written. */
  fingerprint: string;
  /** True for a function or class with nothing in it. */
  empty: boolean;
  /** First and last line, counted from 1. */
  lines: [number, number];
};

const GRAMMARS: Record<string, string> = {
  ts: "tree-sitter-typescript/tree-sitter-typescript.wasm",
  mts: "tree-sitter-typescript/tree-sitter-typescript.wasm",
  cts: "tree-sitter-typescript/tree-sitter-typescript.wasm",
  tsx: "tree-sitter-typescript/tree-sitter-tsx.wasm",
  js: "tree-sitter-javascript/tree-sitter-javascript.wasm",
  mjs: "tree-sitter-javascript/tree-sitter-javascript.wasm",
  cjs: "tree-sitter-javascript/tree-sitter-javascript.wasm",
  jsx: "tree-sitter-javascript/tree-sitter-javascript.wasm",
  py: "tree-sitter-python/tree-sitter-python.wasm",
};
export const hasGrammar = (extension: string) => extension in GRAMMARS;

const require = createRequire(import.meta.url);
const parsers = new Map<string, Promise<Parser>>();
let ready: Promise<void> | undefined;

function parserFor(extension: string): Promise<Parser> {
  const grammar = GRAMMARS[extension] ?? "";
  let parser = parsers.get(grammar);
  if (!parser) {
    parser = (async () => {
      ready ??= Parser.init();
      await ready;
      const made = new Parser();
      made.setLanguage(await Language.load(require.resolve(grammar)));
      return made;
    })();
    parsers.set(grammar, parser);
  }
  return parser;
}

export const hash = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, 32);

/** Finds every comment and test name in a file, with the code it is about. */
export async function readCode(
  text: string,
  extension: string,
): Promise<Place[]> {
  const parser = await parserFor(extension);
  const tree = parser.parse(text);
  if (!tree) return [];
  const places: Place[] = [];
  const visit = (node: Node) => {
    if (node.type === "comment") {
      const code = codeAfter(node);
      places.push({
        kind: "comment",
        text: node.text,
        index: node.startIndex,
        block: code && blockOf(code),
      });
      return;
    }
    const name = testName(node);
    if (name) {
      places.push({
        kind: "test",
        text: name.text,
        index: name.startIndex,
        block: blockOf(node),
      });
    }
    for (const child of node.children) if (child) visit(child);
  };
  visit(tree.rootNode);
  tree.delete();
  return places;
}

/** The code a comment is about: what follows it, or what is on its line. */
function codeAfter(comment: Node): Node | null {
  const before = comment.previousNamedSibling;
  if (
    before &&
    before.type !== "comment" &&
    comment.nextNamedSibling?.startPosition.row !== comment.endPosition.row &&
    before.endPosition.row === comment.startPosition.row
  ) {
    return before;
  }
  let next = comment.nextNamedSibling;
  while (
    next?.type === "comment" ||
    (next?.type === "jsx_text" && next.text.trim() === "")
  ) {
    next = next.nextNamedSibling;
  }
  if (next) return next;
  // In JSX a comment stands in braces of its own.
  const { parent } = comment;
  return parent?.type === "jsx_expression" ? codeAfter(parent) : null;
}

const blockOf = (node: Node): Block => ({
  fingerprint: hash(meaningOf(node)),
  empty: isEmpty(node),
  lines: [node.startPosition.row + 1, node.endPosition.row + 1],
});

// trace.PRINT.1
/**
 * Writes down what code says without how it is laid out. Spaces, comments,
 * semicolons, closing commas, extra brackets and the kind of quotes are left
 * out, because a formatter changes those. The nesting stays, so moving a line
 * out of an "if" is a change.
 */
function meaningOf(node: Node): string {
  if (node.type === "comment") return "";
  const children = node.children.filter((child) => child !== null);
  if (children.length === 0) {
    const text = /^(["'`]|"""|''')$/.test(node.text) ? '"' : node.text;
    return `${JSON.stringify(
      node.type === "jsx_text" ? text.replace(/\s+/g, " ").trim() : text,
    )} `;
  }
  // The text between the parts of a string, which has no node of its own.
  if (/string/.test(node.type) && children.every((child) => !child.isNamed)) {
    return `${JSON.stringify(node.text.slice(1, -1))} `;
  }
  const parts = children
    .filter((child, index) => {
      if (child.type === ";") return node.type === "for_statement";
      const next = children
        .slice(index + 1)
        .find((other) => other.type !== "comment");
      return child.type !== "," || !next || !/^[)\]}>]$/.test(next.type);
    })
    .map(meaningOf)
    .join("");
  if (node.type === "parenthesized_expression") {
    return parts.slice('"(" '.length, -'")" '.length);
  }
  return `(${node.type} ${parts})`;
}

const FUNCTIONS = new Set([
  "function_declaration",
  "function_expression",
  "generator_function",
  "generator_function_declaration",
  "arrow_function",
  "method_definition",
  "function_definition",
  "function_signature",
]);
const CLASSES = new Set([
  "class_declaration",
  "abstract_class_declaration",
  "class",
  "class_definition",
]);
/** Statements that only hold a function, and where in them it is. */
const HOLDERS: Record<string, string> = {
  export_statement: "declaration",
  decorated_definition: "definition",
  variable_declarator: "value",
  pair: "value",
  public_field_definition: "value",
  field_definition: "value",
  assignment_expression: "right",
  assignment: "right",
};

/** Whether this is a function or class that was named but not written yet. */
function isEmpty(node: Node): boolean {
  const field = HOLDERS[node.type];
  const inner =
    (field && node.childForFieldName(field)) ||
    ([
      "lexical_declaration",
      "variable_declaration",
      "expression_statement",
    ].includes(node.type) &&
      node.namedChildCount === 1 &&
      node.namedChild(0)) ||
    (node.type === "export_statement" && node.childForFieldName("value"));
  if (inner) return isEmpty(inner);
  if (!FUNCTIONS.has(node.type) && !CLASSES.has(node.type)) return false;
  const body = node.childForFieldName("body");
  if (!body) return true;
  if (!/block|body/.test(body.type)) return false; // An arrow with a value.
  return body.namedChildren.every(
    (child) =>
      !child ||
      ["comment", "pass_statement", "empty_statement"].includes(child.type) ||
      // A note for readers, or "..." in Python.
      (child.type === "expression_statement" &&
        /^(string|ellipsis)$/.test(child.namedChild(0)?.type ?? "")),
  );
}

const TESTS = /^(test|it|describe|suite|xtest|xit|fit)$/;

/** The name of a test, when this node is one. */
function testName(node: Node): Node | null {
  if (node.type === "function_definition") {
    const name = node.childForFieldName("name");
    return name?.text.startsWith("test") ? name : null;
  }
  if (node.type !== "call_expression") return null;
  let callee = node.childForFieldName("function");
  while (callee && callee.type !== "identifier") {
    callee =
      callee.childForFieldName("object") ??
      callee.childForFieldName("function");
  }
  if (!callee || !TESTS.test(callee.text)) return null;
  const first = node.childForFieldName("arguments")?.namedChild(0);
  return first && /^(string|template_string)$/.test(first.type) ? first : null;
}

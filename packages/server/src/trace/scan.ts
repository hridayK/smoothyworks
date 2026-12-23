/*
 * Copyright 2026 Canvis Software LLC
 * Licensed under the Apache License, Version 2.0.
 *
 * Ported from "src/core/push.ts" in https://github.com/acai-sh/cli, commit
 * 6ec9df89dda3c6f2812323313f399691b3f6bcd6.
 *
 * This file was changed. It records every use of an ID and not only the first
 * in each file, reads only comments and test names, reads only code files that
 * Git does not ignore, uses this project's ID format, and says what code
 * follows each ID. Everything about pushing and feature files was removed.
 */
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { type Block, hasGrammar, type Place, readCode } from "./code.ts";
import { git } from "./git.ts";
import { isKnown, readLines } from "./lines.ts";

export type Reference = {
  id: string;
  path: string;
  line: number;
  kind: Place["kind"];
  /** Whether it is in a file with tests. */
  isTest: boolean;
  block: Block | null;
};

const IGNORED_DIRS = new Set([
  ".git",
  ".plans",
  "node_modules",
  "coverage",
  "dist",
]);
const TEST_PATH_SEGMENTS = new Set(["test", "tests", "__tests__", "e2e"]);
const ID_PATTERN =
  /(?<![\w.-])[a-z][a-z0-9-]*\.[A-Z][A-Z0-9_]*\.[1-9][0-9]*(?![\w-]|\.\w)/g;
/** The same ID as Python writes it in the name of a test. */
const PLAIN_ID_PATTERN =
  /(?<=_)[a-z][a-z0-9_]*?_[A-Z][A-Z0-9_]*_[1-9][0-9]*(?![0-9])/g;

// trace.SCAN.1
/** Finds every use of an ID in a repository. */
export async function scanReferences(
  root: string,
  features?: readonly string[],
): Promise<Reference[]> {
  const wanted = features && new Set(features);
  const files = (await listRepoFiles(root)).filter(shouldScan);
  const references: Reference[] = [];
  // A few at a time, so a big repository does not open every file at once.
  const queue = files.values();
  const work = async () => {
    for (const path of queue) {
      let text: string;
      try {
        text = await readFile(join(root, path), "utf8");
      } catch {
        continue; // Removed since Git listed it, or a link to nowhere.
      }
      references.push(...(await scanText(path, text, wanted)));
    }
  };
  await Promise.all(Array.from({ length: 8 }, work));
  return references.sort(compareReferences);
}

/** Finds every use of an ID in one file. */
export async function scanText(
  path: string,
  source: string,
  wanted?: ReadonlySet<string>,
): Promise<Reference[]> {
  const text = source.replaceAll("\r\n", "\n");
  const hasId = [
    ...text.matchAll(ID_PATTERN),
    ...text.matchAll(PLAIN_ID_PATTERN),
  ];
  if (hasId.length === 0) return []; // Most files, which saves reading them.
  const extension = extensionOf(path);
  const isTest = isTestPath(path);
  const places = hasGrammar(extension)
    ? await readCode(text, extension)
    : readLines(text, extension, isTest);
  return places.flatMap(({ kind, text: words, index, block }) =>
    idsIn(words).flatMap(({ id, at }): Reference[] => {
      const feature = id.split(".", 1)[0] ?? "";
      if (wanted && !wanted.has(feature)) return [];
      const line = lineAt(text, index + at);
      return [{ id, path, line, kind, isTest, block }];
    }),
  );
}

/** Every ID in some words, also written with underscores in a test name. */
export function idsIn(words: string): { id: string; at: number }[] {
  const found = [...words.matchAll(ID_PATTERN)].map((match) => ({
    id: match[0],
    at: match.index,
  }));
  if (!/^test/.test(words)) return found;
  for (const match of words.matchAll(PLAIN_ID_PATTERN)) {
    const parts = match[0].match(
      /^([a-z][a-z0-9_]*?)_([A-Z][A-Z0-9_]*)_(\d+)$/,
    );
    if (!parts) continue;
    const [, name = "", section, number] = parts;
    // Where the feature begins is not known, so every start is offered. Only
    // features that have a plan are looked at later.
    const words = name.split("_").filter(Boolean);
    words.forEach((_, from) => {
      const feature = words.slice(from).join("-");
      found.push({ id: `${feature}.${section}.${number}`, at: match.index });
    });
  }
  return found;
}

function lineAt(text: string, index: number): number {
  let line = 1;
  for (let cursor = 0; cursor < index; cursor += 1) {
    if (text[cursor] === "\n") line += 1;
  }
  return line;
}

// trace.SCAN.2
/** Lists the files that Git keeps or would keep, so not the ignored ones. */
async function listRepoFiles(root: string): Promise<string[]> {
  const listed = await git(
    root,
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
  );
  if (listed === null) throw new Error(`${root} is not a Git repository.`);
  return [...new Set(listed.split("\0").filter(Boolean))].sort();
}

const extensionOf = (path: string) => extname(path).slice(1).toLowerCase();

function shouldScan(path: string): boolean {
  if (path.split("/").some((segment) => IGNORED_DIRS.has(segment)))
    return false;
  const extension = extensionOf(path);
  return hasGrammar(extension) || isKnown(extension);
}

function isTestPath(path: string): boolean {
  const segments = path.split("/");
  if (segments.some((segment) => TEST_PATH_SEGMENTS.has(segment))) return true;
  const name = segments.at(-1) ?? "";
  return /(^|[._-])(test|spec)s?\.[^.]+$/i.test(name) || /^test_/.test(name);
}

function compareReferences(left: Reference, right: Reference): number {
  return (
    left.id.localeCompare(right.id) ||
    left.path.localeCompare(right.path) ||
    left.line - right.line
  );
}

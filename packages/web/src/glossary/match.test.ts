import type { GlossaryTerm } from "@planner/schema";
import { expect, test } from "vitest";
import { matcher } from "./match.ts";

const entry = (term: string, ...otherNames: string[]): GlossaryTerm => ({
  id: term,
  term,
  meaning: "",
  otherNames,
  version: 1,
});
const terms = [
  entry("queue"),
  entry("Dead-letter queue", "DLQ"),
  entry("C++ (new)"),
  entry("Größe"),
];
const found = (text: string) =>
  matcher(terms)(text)
    .filter((piece) => piece.term)
    .map((piece) => [piece.text, piece.term?.term]);

test("glossary.VIEW.1: terms and other names are found, ignoring case", () => {
  expect(found("Send it to the dlq, then the Queue.")).toEqual([
    ["dlq", "Dead-letter queue"],
    ["Queue", "queue"],
  ]);
  expect(found("GRÖSSE größe c++ (new)")).toEqual([
    ["größe", "Größe"],
    ["c++ (new)", "C++ (new)"],
  ]);
});

test("glossary.VIEW.1: the longest name wins and parts of words do not count", () => {
  expect(found("A dead-letter\nqueue")).toEqual([
    ["dead-letter\nqueue", "Dead-letter queue"],
  ]);
  expect(found("enqueue queued my_queue queue2")).toEqual([]);
});

test("glossary.VIEW.1: the text itself never changes", () => {
  const text = "The DLQ (a queue) holds C++ (new) messages.";
  const join = (pieces: { text: string }[]) =>
    pieces.map((piece) => piece.text).join("");
  expect(join(matcher(terms)(text))).toBe(text);
  expect(matcher([])(text)).toEqual([{ text }]);
});

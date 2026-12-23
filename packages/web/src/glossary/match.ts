import { type GlossaryTerm, nameKey } from "@planner/schema";

export type Piece = { text: string; term?: GlossaryTerm };

const literal = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");

// glossary.VIEW.1
/** Returns a function that splits text into plain pieces and glossary terms. */
export function matcher(terms: GlossaryTerm[]): (text: string) => Piece[] {
  const byName = new Map<string, GlossaryTerm>();
  for (const term of terms) {
    for (const name of [term.term, ...term.otherNames]) {
      byName.set(nameKey(name), term);
    }
  }
  if (byName.size === 0) return (text) => [{ text }];
  // Longer names come first, so "dead-letter queue" wins over "queue".
  const names = [...byName.keys()]
    .sort((a, b) => b.length - a.length)
    .map((name) => literal(name).replaceAll(" ", "\\s+"));
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])(${names.join("|")})(?![\\p{L}\\p{N}_])`,
    "giu",
  );
  // With one group, every second piece is a match.
  return (text) =>
    text
      .split(pattern)
      .map((piece, index): Piece => {
        const term = index % 2 === 1 ? byName.get(nameKey(piece)) : undefined;
        return { text: piece, ...(term && { term }) };
      })
      .filter((piece) => piece.text !== "");
}

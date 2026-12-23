import { z } from "zod";

/** Two names are the same when they differ only in case or spacing. */
export const nameKey = (name: string) =>
  name.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

const words = z.string().trim().min(1, "This cannot be empty.");

// glossary.TERM.1
export const termSchema = z
  .strictObject({
    term: words,
    meaning: words,
    otherNames: z.array(words),
  })
  .superRefine(({ term, otherNames }, context) => {
    const seen = new Set([nameKey(term)]);
    otherNames.forEach((name, index) => {
      if (seen.has(nameKey(name))) {
        context.addIssue({
          code: "custom",
          path: ["otherNames", index],
          message: `"${name}" is used twice in this entry.`,
        });
      }
      seen.add(nameKey(name));
    });
  });

export type NewTerm = z.infer<typeof termSchema>;
/** A term from an agent, which counts only once a person accepts it. */
export type TermSuggestion = NewTerm & { id: string; suggestedBy: string };
export type GlossaryTerm = NewTerm & { id: string; version: number };

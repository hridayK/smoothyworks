import type { RepositoryView } from "@planner/schema";

// trace.EXPORT.1
/** What to ask before approving, or null when there is nothing to warn about. */
export function approvalWarning(
  revision: number,
  openComments: number,
  { folder, visibility }: RepositoryView,
): string | null {
  const reasons: string[] = [];
  if (openComments > 0) {
    const count =
      openComments === 1 ? "1 comment is" : `${openComments} comments are`;
    reasons.push(`${count} still open.`);
  }
  if (folder && visibility === "public") {
    reasons.push(
      `The plan and glossary will be saved in ${folder}, and that repository is public. Anyone can read them once they are pushed.`,
    );
  }
  if (folder && visibility === "unknown") {
    reasons.push(
      `The plan and glossary will be saved in ${folder}. It could not be checked whether that repository is public, so others may be able to read them once they are pushed.`,
    );
  }
  if (reasons.length === 0) return null;
  return [...reasons, `Approve revision ${revision} anyway?`].join("\n\n");
}

import type { Change } from "@planner/schema";

/** How each kind of change looks. The word is always shown with the colour. */
export const CHANGES: Record<
  Change,
  { label: string; chip: string; border: string; line: string }
> = {
  added: {
    label: "Added",
    chip: "bg-added text-on-added",
    border: "border-on-added",
    line: "stroke-on-added!",
  },
  removed: {
    label: "Removed",
    chip: "bg-removed text-on-removed",
    border: "border-dashed border-on-removed",
    line: "stroke-on-removed! [stroke-dasharray:6_4]",
  },
  changed: {
    label: "Changed",
    chip: "bg-changed text-on-changed",
    border: "border-on-changed",
    line: "stroke-on-changed!",
  },
};

export function ChangeLabel({ change }: { change: Change | undefined }) {
  if (!change) return null;
  return (
    <span
      className={`shrink-0 rounded px-1.5 py-0.5 font-sans text-xs font-medium ${CHANGES[change].chip}`}
    >
      {CHANGES[change].label}
    </span>
  );
}

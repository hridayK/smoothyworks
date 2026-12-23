import type { StepState } from "@planner/schema";

/** The name and look of each state. The word is always shown. */
const STATES: Record<StepState, { label: string; chip: string }> = {
  planned: { label: "Planned", chip: "border-control text-muted" },
  tagged: {
    label: "Tagged",
    chip: "border-transparent bg-kind-other text-on-kind-other",
  },
  tested: {
    label: "Tested",
    chip: "border-transparent bg-kind-api text-on-kind-api",
  },
  accepted: {
    label: "Accepted",
    chip: "border-transparent bg-added text-on-added",
  },
  "needs-review": {
    label: "Needs review",
    chip: "border-transparent bg-changed text-on-changed",
  },
};

export function StateLabel({ state }: { state: StepState | undefined }) {
  if (!state) return null;
  const { label, chip } = STATES[state];
  return (
    <span
      className={`shrink-0 rounded border px-1.5 py-0.5 font-sans text-xs font-medium ${chip}`}
    >
      {label}
    </span>
  );
}

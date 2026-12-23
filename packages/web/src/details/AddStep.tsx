import type { Plan } from "@planner/schema";
import { type FormEvent, useState } from "react";
import { addStep, nextStepId, SECTION_PATTERN } from "../edit/edits.ts";
import { Button } from "../ui.tsx";

type AddStepProps = {
  plan: Plan;
  nodeId: string;
  onEdit: (change: (plan: Plan) => Plan) => void;
};

// canvas.EDIT.2
export function AddStep({ plan, nodeId, onEdit }: AddStepProps) {
  const lastSection = plan.steps
    .findLast((step) => step.nodeId === nodeId)
    ?.id.split(".")[1];
  const [typed, setTyped] = useState<string | null>(null);
  const [text, setText] = useState("");
  const section = typed ?? lastSection ?? "";
  const valid = SECTION_PATTERN.test(section);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !text.trim()) return;
    onEdit((now) => addStep(now, nodeId, section, text.trim()));
    setText("");
  }

  const input =
    "mt-1 block w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-normal dark:border-stone-700 dark:bg-stone-900";

  return (
    <form onSubmit={submit} className="space-y-3">
      <h3 className="font-semibold">Add a step</h3>
      <label className="block text-sm font-medium">
        Section
        <input
          className={`${input} font-mono`}
          placeholder="ACCESS"
          value={section}
          onChange={(event) =>
            setTyped(event.target.value.toUpperCase().replace(/[\s-]/g, "_"))
          }
        />
      </label>
      <p className="text-sm text-stone-600 dark:text-stone-400">
        {valid ? (
          <>
            Its ID will be{" "}
            <span className="font-mono text-xs">
              {nextStepId(plan, section)}
            </span>
          </>
        ) : (
          "Start with a letter, then use letters, numbers and underscores."
        )}
      </p>
      <label className="block text-sm font-medium">
        What the code should do
        <textarea
          className={input}
          rows={3}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <Button type="submit" disabled={!valid || !text.trim()}>
        Add step
      </Button>
    </form>
  );
}

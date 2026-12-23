import {
  FEATURE_PATTERN,
  type PlanFile,
  type ProjectSummary,
  parsePlanFile,
} from "@planner/schema";
import { type ChangeEvent, type FormEvent, useRef, useState } from "react";
import example from "../../../../examples/notifications.json";
import { ApiError, api } from "../api.ts";
import { readFile } from "../planFiles.ts";
import { goTo, planPath } from "../route.ts";
import { Button, Field, inputClass, Link } from "../ui.tsx";

type ProjectProps = {
  project: ProjectSummary;
  attempt: (work: () => Promise<unknown>) => Promise<boolean>;
  onProblem: (message: string) => void;
};

export function Project({ project, attempt, onProblem }: ProjectProps) {
  const [open, setOpen] = useState<"rename" | "plan" | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  async function add(file: PlanFile) {
    await attempt(async () => {
      let id: string;
      try {
        ({ id } = await api.importPlan(project.id, file));
      } catch (error) {
        const existing = error instanceof ApiError && error.problem.existing;
        if (!existing) throw error;
        const question = `Replace the draft and comments of "${existing.title}" with "${file.plan.title}"? This cannot be undone. Submitted revisions are kept.`;
        if (!window.confirm(question)) return;
        ({ id } = await api.importPlan(project.id, file, existing.version));
      }
      goTo(planPath(id));
    });
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    if (!chosen) return;
    const result = readFile(await chosen.text());
    input.value = ""; // Lets the same file be chosen again.
    if (result.ok) return add(result.file);
    const [first, ...others] = result.errors;
    const more = others.length > 0 ? ` (and ${others.length} more)` : "";
    const place = first?.path ? `${first.path}: ` : "";
    onProblem(
      `${chosen.name} was not imported. ${place}${first?.message}${more}`,
    );
  }

  function addExample() {
    const parsed = parsePlanFile(example);
    if (parsed.ok) add(parsed.file);
  }

  return (
    <section aria-label={project.name} className="space-y-3">
      <div className="flex items-center gap-2">
        <h2 className="mr-auto truncate text-lg font-semibold">
          {project.name}
        </h2>
        <Button onClick={() => setOpen(open === "rename" ? null : "rename")}>
          Rename
        </Button>
        <Button onClick={() => picker.current?.click()}>Import</Button>
        <input
          ref={picker}
          type="file"
          accept=".json,application/json"
          aria-label="Plan file"
          className="hidden"
          onChange={importFile}
        />
        <Button onClick={() => setOpen(open === "plan" ? null : "plan")}>
          New plan
        </Button>
      </div>
      {open === "rename" && (
        <Field
          label="Project name"
          value={project.name}
          onCommit={(name) =>
            attempt(() => api.renameProject(project.id, name))
          }
        />
      )}
      {open === "plan" && <NewPlan projectId={project.id} attempt={attempt} />}
      {project.plans.length === 0 ? (
        <div className="flex items-center gap-3 text-sm text-muted">
          <p>No plans yet.</p>
          <Button className="text-ink" onClick={addExample}>
            Add the example
          </Button>
        </div>
      ) : (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
          {project.plans.map((plan) => (
            <li key={plan.id}>
              <Link
                to={planPath(plan.id)}
                className="flex items-baseline gap-3 px-4 py-3 hover:bg-hover"
              >
                <span className="font-medium">{plan.title}</span>
                <span className="mr-auto font-mono text-xs text-muted">
                  {plan.feature}
                </span>
                <span className="text-sm text-muted">
                  {plan.revision === null
                    ? "Not submitted yet"
                    : `Revision ${plan.revision}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type NewPlanProps = {
  projectId: string;
  attempt: ProjectProps["attempt"];
};

function NewPlan({ projectId, attempt }: NewPlanProps) {
  const [title, setTitle] = useState("");
  const [typed, setTyped] = useState<string | null>(null);
  const suggested = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+|-+$/g, "");
  const feature = typed ?? suggested;
  const valid = FEATURE_PATTERN.test(feature);

  async function submit(event: FormEvent) {
    event.preventDefault();
    await attempt(async () => {
      const { id } = await api.createPlan(projectId, { feature, title });
      goTo(planPath(id));
    });
  }

  const box = `mt-1 block w-full font-normal ${inputClass}`;
  return (
    <form
      onSubmit={submit}
      className="space-y-3 rounded-lg border border-line p-4"
    >
      <label className="block text-sm font-medium">
        Title
        <input
          className={box}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="block text-sm font-medium">
        Feature
        <input
          className={`${box} font-mono`}
          value={feature}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <p className="text-sm text-muted">
        {feature && !valid
          ? "Start with a lowercase letter, then use lowercase letters, numbers and hyphens."
          : `Step IDs will start with "${valid ? feature : "feature"}." and this cannot be changed later.`}
      </p>
      <Button type="submit" disabled={!valid || !title.trim()}>
        Create plan
      </Button>
    </form>
  );
}

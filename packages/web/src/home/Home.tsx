import { PRODUCT_NAME, type ProjectSummary } from "@planner/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api, messageOf } from "../api.ts";
import {
  download,
  oldBrowserPlan,
  removeOldBrowserPlan,
} from "../planFiles.ts";
import { ThemePicker } from "../theme/ThemePicker.tsx";
import { Alert, Button, inputClass } from "../ui.tsx";
import { Project } from "./Project.tsx";
import { Tokens } from "./Tokens.tsx";

/** Every project and plan on this server. */
export function Home() {
  const queries = useQueryClient();
  const { data, error } = useQuery({
    queryKey: ["projects"],
    queryFn: api.projects,
  });
  const [problem, setProblem] = useState<string | null>(null);

  async function attempt(work: () => Promise<unknown>): Promise<boolean> {
    try {
      await work();
      setProblem(null);
      return true;
    } catch (failure) {
      setProblem(messageOf(failure));
      return false;
    } finally {
      await queries.invalidateQueries({ queryKey: ["projects"] });
    }
  }

  const message = problem ?? (error && messageOf(error));
  return (
    <div className="flex h-full flex-col bg-page text-ink">
      <header className="flex items-center gap-2 border-b border-line px-4 py-2">
        <h1 className="mr-auto font-semibold capitalize">{PRODUCT_NAME}</h1>
        <ThemePicker />
      </header>
      {message && (
        <Alert message={message}>
          {problem && <Button onClick={() => setProblem(null)}>Dismiss</Button>}
        </Alert>
      )}
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-3xl space-y-10 px-6 py-8">
          <OldPlan />
          {data?.map((project: ProjectSummary) => (
            <Project
              key={project.id}
              project={project}
              attempt={attempt}
              onProblem={setProblem}
            />
          ))}
          {data && <NewProject first={data.length === 0} attempt={attempt} />}
          {data && <Tokens attempt={attempt} />}
        </div>
      </main>
    </div>
  );
}

type NewProjectProps = {
  first: boolean;
  attempt: (work: () => Promise<unknown>) => Promise<boolean>;
};

function NewProject({ first, attempt }: NewProjectProps) {
  const [name, setName] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (await attempt(() => api.createProject(name))) setName("");
  }
  return (
    <form onSubmit={submit} className="space-y-3">
      <h2 className="font-semibold">
        {first ? "Create your first project" : "New project"}
      </h2>
      {first && (
        <p className="text-sm text-muted">
          A project is one Git repository. It holds a plan for each feature.
        </p>
      )}
      <div className="flex items-end gap-2">
        <label className="flex-1 text-sm font-medium">
          Project name
          <input
            className={`mt-1 block w-full font-normal ${inputClass}`}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <Button type="submit" disabled={!name.trim()}>
          Create project
        </Button>
      </div>
    </form>
  );
}

/** Offers the plan that the first prototype kept in the browser. */
function OldPlan() {
  const [file, setFile] = useState(oldBrowserPlan);
  if (!file) return null;
  function remove() {
    const question = `Delete "${file?.plan.title}" from this browser? Export it first to keep a copy.`;
    if (!window.confirm(question)) return;
    removeOldBrowserPlan();
    setFile(null);
  }
  return (
    <section
      aria-label="Plan in this browser"
      className="space-y-3 rounded-lg border border-control p-4 text-sm"
    >
      <p>
        "{file.plan.title}" is still saved in this browser from an earlier
        version. To keep it, export it and then import the file into a project.
      </p>
      <div className="flex gap-2">
        <Button onClick={() => download(file)}>Export it</Button>
        <Button onClick={remove}>Delete it</Button>
      </div>
    </section>
  );
}

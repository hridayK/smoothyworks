import type { PlanTrace, StepTrace } from "@planner/schema";
import { Button } from "../ui.tsx";
import { StateLabel } from "./StateLabel.tsx";

/** Opens a file in VS Code, which is on the same computer as the server. */
function editorLink(folder: string, path: string, line: number): string {
  const file = `${folder}/${path}`.replaceAll("\\", "/").replace(/^\//, "");
  const parts = file.split("/").map(encodeURIComponent).join("/");
  // The colon after a Windows drive has to stay as it is.
  return `vscode://file/${parts.replace(/^([a-z])%3A/i, "$1:")}:${line}`;
}

const HELP: Record<StepTrace["state"], string> = {
  planned: "No code names this step yet.",
  tagged: "The code names this step, but no passing test proves it yet.",
  tested: "A passing test names this step.",
  accepted: "A person checked this code.",
  "needs-review": "The step or its code changed after it was accepted.",
};

// trace.VIEW.1
/** What the code has for one step, and a way to accept it. */
export function CodeTrace({
  folder,
  trace,
  onAccept,
}: {
  folder: string;
  trace: StepTrace;
  onAccept: () => void;
}) {
  return (
    <section aria-label="Code" className="space-y-3 text-sm">
      <h3 className="flex items-center gap-2 font-semibold">
        Code <StateLabel state={trace.state} />
      </h3>
      <p className="text-muted">{HELP[trace.state]}</p>
      {trace.places.map(({ path, line, code }) => (
        <div key={`${path}:${line}`}>
          <a
            className="font-mono text-xs break-all underline"
            href={editorLink(folder, path, line)}
            title="Open in VS Code"
          >
            {path}:{line}
          </a>
          <pre className="mt-1 max-h-60 overflow-auto rounded-md border border-line bg-surface p-2 text-xs">
            {code}
          </pre>
        </div>
      ))}
      {trace.tests.length > 0 && (
        <ul className="space-y-1">
          {trace.tests.map(({ name, outcome }, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two tests can have the same name
            <li key={index}>
              <span className="font-medium">
                {outcome === "passed"
                  ? "Passed"
                  : outcome === "failed"
                    ? "Failed"
                    : "Skipped"}
                :
              </span>{" "}
              {name}
            </li>
          ))}
        </ul>
      )}
      {trace.canAccept && <Button onClick={onAccept}>Accept this code</Button>}
    </section>
  );
}

/** Where the code of a plan is, and whether the plan is saved with it. */
export function RepositoryInfo({
  trace: { folder, problem, revision, saved },
}: {
  trace: PlanTrace;
}) {
  return (
    <section aria-label="Repository" className="space-y-2 text-sm">
      <h3 className="font-semibold">Repository</h3>
      {folder ? (
        <p className="font-mono text-xs break-all">{folder}</p>
      ) : (
        <p className="text-muted">
          None is connected. Run <code>planner init</code> in the repository to
          save approved plans there and see which steps are built.
        </p>
      )}
      {problem && <p>{problem}</p>}
      {folder && !problem && revision && (
        <p className="text-muted">
          {saved
            ? `Revision ${revision} is saved there.`
            : `Revision ${revision} is not saved there yet.`}
        </p>
      )}
    </section>
  );
}

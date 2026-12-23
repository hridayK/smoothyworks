import { type PlanFile, parsePlanFile } from "@planner/schema";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import example from "../../../examples/notifications.json";
import { autoLayout, NODE_HEIGHT, NODE_WIDTH } from "./canvas/layout.ts";
import { fitOptions, PlanCanvas } from "./canvas/PlanCanvas.tsx";
import { Details } from "./details/Details.tsx";
import {
  addLink,
  addNode,
  canConnect,
  deleteLink,
  deleteNode,
  moveNode,
} from "./edit/edits.ts";
import { useHistory } from "./edit/history.ts";
import { Outline } from "./outline/Outline.tsx";
import { planText } from "./planText.ts";
import { download, load, readFile, save } from "./storage.ts";
import type { Target } from "./target.ts";
import { Button } from "./ui.tsx";

type Opened = { key: number; file: PlanFile; problem: string | null };

function openSaved(): Opened {
  const { file, problem } = load();
  if (file) return { key: 0, file, problem };
  const parsed = parsePlanFile(example);
  if (!parsed.ok) throw new Error("The example plan is not valid.");
  return { key: 0, file: parsed.file, problem };
}

export function App() {
  const [opened, setOpened] = useState(openSaved);
  return (
    <ReactFlowProvider key={opened.key}>
      <Editor
        initial={opened.file}
        initialProblem={opened.problem}
        onImport={(file) =>
          setOpened((old) => ({ key: old.key + 1, file, problem: null }))
        }
      />
    </ReactFlowProvider>
  );
}

type EditorProps = {
  initial: PlanFile;
  initialProblem: string | null;
  onImport: (file: PlanFile) => void;
};

function Editor({ initial, initialProblem, onImport }: EditorProps) {
  const history = useHistory(initial.plan);
  const { present: plan, edit, undo, redo } = history;
  const [threads, setThreads] = useState(initial.comments);
  const [problem, setProblem] = useState(initialProblem);
  const [asText, setAsText] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Target | null>(null);
  const [focus, setFocus] = useState<Target | null>(null);
  const flow = useReactFlow();

  function goTo(target: Target) {
    setSelected(target);
    setFocus({ ...target });
  }

  function tidy() {
    edit((now) => ({ ...now, layout: autoLayout(now) }));
    requestAnimationFrame(() => flow.fitView(fitOptions));
  }

  function addAtCentre() {
    const box = document.querySelector("main")?.getBoundingClientRect();
    if (!box) return;
    const centre = flow.screenToFlowPosition({
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    });
    const id = `node-${crypto.randomUUID()}`;
    const at = {
      x: centre.x - NODE_WIDTH / 2,
      y: centre.y - NODE_HEIGHT / 2,
    };
    edit((now) => addNode(now, id, at));
    goTo({ kind: "node", id });
  }

  useEffect(() => {
    if (!save({ plan, comments: threads })) {
      setProblem("This browser could not save your changes. Export the plan.");
    }
  }, [plan, threads]);

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const chosen = input.files?.[0];
    if (!chosen) return;
    const result = readFile(await chosen.text());
    input.value = ""; // Lets the same file be chosen again.
    if (!result.ok) {
      const [first, ...others] = result.errors;
      const more = others.length > 0 ? ` (and ${others.length} more)` : "";
      const place = first?.path ? `${first.path}: ` : "";
      setProblem(
        `${chosen.name} was not imported. ${place}${first?.message}${more}`,
      );
      return;
    }
    const question = `Replace "${plan.title}" and its comments with "${result.file.plan.title}"? This cannot be undone. Export first to keep a copy.`;
    if (window.confirm(question)) onImport(result.file);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const at = event.target as HTMLElement;
      if (at.closest("input, textarea, select")) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === "z" && !event.shiftKey) undo();
        else if (key === "y" || key === "z") redo();
        else return;
        event.preventDefault();
        return;
      }
      if (key !== "delete" && key !== "backspace") return;
      const onCanvas = at === document.body || at.closest("main");
      if (!selected || selected.kind === "step" || !onCanvas) return;
      const { id } = selected;
      edit((now) =>
        selected.kind === "node" ? deleteNode(now, id) : deleteLink(now, id),
      );
      setSelected(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selected, edit, undo, redo]);

  return (
    <div className="flex h-full flex-col bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <header className="flex items-center gap-2 border-b border-stone-200 px-4 py-2 dark:border-stone-800">
        <h1 className="mr-auto truncate font-semibold">{plan.title}</h1>
        <Button onClick={undo} disabled={!history.canUndo}>
          Undo
        </Button>
        <Button onClick={redo} disabled={!history.canRedo}>
          Redo
        </Button>
        <Button onClick={addAtCentre} disabled={asText}>
          Add node
        </Button>
        <Button onClick={tidy} disabled={asText}>
          Tidy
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
        <Button onClick={() => download({ plan, comments: threads })}>
          Export
        </Button>
        <Button onClick={() => setAsText(!asText)}>
          {asText ? "Show graph" : "Show text"}
        </Button>
      </header>
      {problem && (
        <div
          role="alert"
          className="flex items-center gap-3 bg-red-100 px-4 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100"
        >
          <span className="mr-auto">{problem}</span>
          <Button onClick={() => setProblem(null)}>Dismiss</Button>
        </div>
      )}
      {asText ? (
        <main className="min-h-0 flex-1 overflow-y-auto">
          <pre className="mx-auto max-w-3xl px-6 py-8 font-sans whitespace-pre-wrap">
            {planText(plan)}
          </pre>
        </main>
      ) : (
        <div className="flex min-h-0 flex-1">
          <Outline plan={plan} selected={selected} onSelect={goTo} />
          <main className="min-w-0 flex-1">
            <PlanCanvas
              plan={plan}
              threads={threads}
              selected={selected}
              onSelect={setSelected}
              focus={focus}
              onMove={(id, to) => edit((now) => moveNode(now, id, to))}
              canConnect={(from, to) => canConnect(plan, from, to)}
              onConnect={(from, to) => {
                const id = `link-${crypto.randomUUID()}`;
                edit((now) => addLink(now, id, from, to));
                setSelected({ kind: "link", id });
              }}
            />
          </main>
          <Details
            plan={plan}
            selected={selected}
            onSelect={setSelected}
            onEdit={edit}
            threads={threads}
            onComment={setThreads}
          />
        </div>
      )}
    </div>
  );
}

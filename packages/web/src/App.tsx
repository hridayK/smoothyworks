import { type Plan, parsePlan } from "@planner/schema";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { useEffect, useState } from "react";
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
import type { Target } from "./target.ts";
import { Button } from "./ui.tsx";

const parsed = parsePlan(example);

export function App() {
  if (!parsed.ok) return <p>The example plan is not valid.</p>;
  return (
    <ReactFlowProvider>
      <Editor initial={parsed.plan} />
    </ReactFlowProvider>
  );
}

function Editor({ initial }: { initial: Plan }) {
  const history = useHistory(initial);
  const { present: plan, edit, undo, redo } = history;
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
        <Button onClick={addAtCentre}>Add node</Button>
        <Button onClick={tidy}>Tidy</Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <Outline plan={plan} selected={selected} onSelect={goTo} />
        <main className="min-w-0 flex-1">
          <PlanCanvas
            plan={plan}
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
        />
      </div>
    </div>
  );
}

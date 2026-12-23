import { type Plan, parsePlan } from "@planner/schema";
import { ReactFlowProvider, useReactFlow } from "@xyflow/react";
import { useState } from "react";
import example from "../../../examples/notifications.json";
import { autoLayout } from "./canvas/layout.ts";
import { fitOptions, PlanCanvas } from "./canvas/PlanCanvas.tsx";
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
  const [plan, setPlan] = useState(initial);
  const [selected, setSelected] = useState<Target | null>(null);
  const [focus, setFocus] = useState<Target | null>(null);
  const flow = useReactFlow();

  function goTo(target: Target) {
    setSelected(target);
    setFocus({ ...target });
  }

  function tidy() {
    setPlan({ ...plan, layout: autoLayout(plan) });
    requestAnimationFrame(() => flow.fitView(fitOptions));
  }

  return (
    <div className="flex h-full flex-col bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <header className="flex items-center gap-2 border-b border-stone-200 px-4 py-2 dark:border-stone-800">
        <h1 className="mr-auto truncate font-semibold">{plan.title}</h1>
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
          />
        </main>
      </div>
    </div>
  );
}

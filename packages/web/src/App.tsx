import { parsePlan } from "@planner/schema";
import example from "../../../examples/notifications.json";
import { PlanCanvas } from "./canvas/PlanCanvas.tsx";

const parsed = parsePlan(example);

export function App() {
  if (!parsed.ok) return <p>The example plan is not valid.</p>;
  return (
    <div className="flex h-full flex-col bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <header className="border-b border-stone-200 px-4 py-3 dark:border-stone-800">
        <h1 className="font-semibold">{parsed.plan.title}</h1>
      </header>
      <main className="min-h-0 flex-1">
        <PlanCanvas plan={parsed.plan} />
      </main>
    </div>
  );
}

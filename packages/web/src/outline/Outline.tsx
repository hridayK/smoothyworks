import type { Plan } from "@planner/schema";
import { type KeyboardEvent, useRef, useState } from "react";
import { isTarget, type Target } from "../target.ts";
import { searchOutline, searchRetired } from "./search.ts";

type OutlineProps = {
  plan: Plan;
  selected: Target | null;
  onSelect: (target: Target) => void;
};

// canvas.OUTLINE.1
export function Outline({ plan, selected, onSelect }: OutlineProps) {
  const [query, setQuery] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const groups = searchOutline(plan, query);
  const retired = searchRetired(plan, query);

  const items = (): HTMLButtonElement[] =>
    Array.from(list.current?.querySelectorAll("button") ?? []);

  function openFirstMatch() {
    const first = groups[0];
    if (!first) return;
    const step = first.steps[0];
    onSelect(
      !first.nodeMatches && step
        ? { kind: "step", id: step.id }
        : { kind: "node", id: first.node.id },
    );
  }

  function moveInList(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const all = items();
    const now = all.indexOf(document.activeElement as HTMLButtonElement);
    all[now + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
  }

  const itemClass = (active: boolean) =>
    `block w-full rounded-md px-2 py-1.5 text-left ${
      active
        ? "bg-blue-100 dark:bg-blue-950"
        : "hover:bg-stone-200/70 dark:hover:bg-stone-800"
    }`;

  return (
    <nav
      aria-label="Outline"
      className="flex w-72 shrink-0 flex-col border-r border-stone-200 dark:border-stone-800"
    >
      <div className="p-3">
        <input
          type="search"
          aria-label="Search nodes and steps"
          placeholder="Search by ID or words"
          className="w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") openFirstMatch();
            if (event.key === "ArrowDown") {
              event.preventDefault();
              items()[0]?.focus();
            }
          }}
        />
      </div>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: arrow keys move between the buttons inside */}
      <div
        ref={list}
        className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-sm"
        onKeyDown={moveInList}
      >
        {groups.length === 0 && retired.length === 0 && (
          <p className="px-2 text-stone-600 dark:text-stone-400">
            Nothing matches this search.
          </p>
        )}
        <ul className="space-y-2">
          {groups.map(({ node, steps }) => (
            <li key={node.id}>
              <button
                type="button"
                className={`${itemClass(isTarget(selected, "node", node.id))} font-medium`}
                onClick={() => onSelect({ kind: "node", id: node.id })}
              >
                {node.title}
              </button>
              <ul>
                {steps.map((step) => (
                  <li key={step.id}>
                    <button
                      type="button"
                      className={itemClass(isTarget(selected, "step", step.id))}
                      onClick={() => onSelect({ kind: "step", id: step.id })}
                    >
                      <span className="block font-mono text-xs text-stone-600 dark:text-stone-400">
                        {step.id}
                      </span>
                      <span className="line-clamp-2">{step.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        {retired.length > 0 && (
          <section aria-label="Retired steps" className="mt-4">
            <h2 className="px-2 font-medium text-stone-600 dark:text-stone-400">
              Retired
            </h2>
            <ul>
              {retired.map((step) => (
                <li key={step.id}>
                  <button
                    type="button"
                    className={itemClass(isTarget(selected, "step", step.id))}
                    onClick={() => onSelect({ kind: "step", id: step.id })}
                  >
                    <span className="block font-mono text-xs text-stone-600 line-through dark:text-stone-400">
                      {step.id}
                    </span>
                    <span className="line-clamp-2">{step.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </nav>
  );
}

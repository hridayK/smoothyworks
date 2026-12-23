import type { PlanNode, PlanStep } from "@planner/schema";
import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import { CommentCount } from "../comments/CommentCount.tsx";
import { NODE_KINDS, NodeIcon } from "./nodeKinds.tsx";

export type PlanFlowNode = Node<
  {
    node: PlanNode;
    steps: PlanStep[];
    expanded: boolean;
    onToggle: (nodeId: string) => void;
    selectedStep: string | null;
    onSelectStep: (stepId: string) => void;
    /** Open comment threads, by step ID, and on the node itself. */
    stepComments: Record<string, number>;
    nodeComments: number;
  },
  "plan"
>;

export function stepCount(count: number): string {
  return count === 1 ? "1 step" : `${count} steps`;
}

export function PlanNodeCard({ data, selected }: NodeProps<PlanFlowNode>) {
  const { node, steps, expanded, onToggle, selectedStep, onSelectStep } = data;
  const { stepComments, nodeComments } = data;
  const allComments = Object.values(stepComments).reduce(
    (sum, count) => sum + count,
    nodeComments,
  );
  return (
    <div
      className={`w-80 rounded-xl border bg-white shadow-sm dark:bg-stone-900 ${
        selected
          ? "border-blue-500 ring-2 ring-blue-500/30"
          : "border-stone-300 dark:border-stone-700"
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="size-3! border-2! border-white! bg-stone-500! dark:border-stone-900!"
      />
      <div className="flex h-20 items-center gap-3 px-4">
        <NodeIcon type={node.type} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold" title={node.title}>
            {node.title}
          </div>
          <div className="text-sm text-stone-600 dark:text-stone-400">
            {NODE_KINDS[node.type].label} · {stepCount(steps.length)}
          </div>
        </div>
        <CommentCount count={allComments} />
        <button
          type="button"
          className="nodrag flex size-8 shrink-0 items-center justify-center rounded-md text-stone-600 hover:bg-stone-100 dark:text-stone-400 dark:hover:bg-stone-800"
          aria-expanded={expanded}
          aria-label={`Steps of ${node.title}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggle(node.id);
          }}
        >
          <svg
            viewBox="0 0 24 24"
            className={`size-5 fill-none stroke-current stroke-2 ${expanded ? "rotate-180" : ""}`}
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>
      </div>
      {expanded && (
        <div className="border-t border-stone-200 px-4 py-3 dark:border-stone-700">
          {node.description && (
            <p className="mb-3 text-sm text-stone-600 dark:text-stone-400">
              {node.description}
            </p>
          )}
          <ol className="space-y-1">
            {steps.map((step) => (
              <li key={step.id} data-step={step.id}>
                <button
                  type="button"
                  aria-pressed={selectedStep === step.id}
                  className={`nodrag -mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1 text-left ${
                    selectedStep === step.id
                      ? "bg-blue-100 dark:bg-blue-950"
                      : "hover:bg-stone-100 dark:hover:bg-stone-800"
                  }`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectStep(step.id);
                  }}
                >
                  <span className="flex items-center justify-between gap-2 font-mono text-xs text-stone-600 dark:text-stone-400">
                    {step.id}
                    <CommentCount count={stepComments[step.id] ?? 0} />
                  </span>
                  <span className="block text-sm">{step.text}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
      <Handle
        type="source"
        position={Position.Bottom}
        className="size-3! border-2! border-white! bg-stone-500! dark:border-stone-900!"
      />
    </div>
  );
}

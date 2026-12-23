import type { Change, PlanNode, PlanStep, StepState } from "@planner/schema";
import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import { CommentCount } from "../comments/CommentCount.tsx";
import { Explained } from "../glossary/Explained.tsx";
import { StateLabel } from "../trace/StateLabel.tsx";
import { CHANGES, ChangeLabel } from "./changes.tsx";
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
    /** When comparing: what happened to the node, and to each of its steps. */
    change?: Change | undefined;
    stepChanges?: Record<string, Change>;
    /** How far each step is in the code, when that is known. */
    stepStates?: Record<string, StepState | undefined> | undefined;
  },
  "plan"
>;

export function stepCount(count: number): string {
  return count === 1 ? "1 step" : `${count} steps`;
}

/** How many steps are proven, or how many there are when that is not known. */
function progress(count: number, states: (StepState | undefined)[]): string {
  if (count === 0 || !states.some(Boolean)) return stepCount(count);
  const done = states.filter((one) => one === "tested" || one === "accepted");
  const again = states.filter((one) => one === "needs-review").length;
  return `${done.length} of ${count} proven${again ? ` · ${again} to review` : ""}`;
}

export function PlanNodeCard({ data, selected }: NodeProps<PlanFlowNode>) {
  const { node, steps, expanded, onToggle, selectedStep, onSelectStep } = data;
  const { stepComments, nodeComments, change, stepChanges = {} } = data;
  const { stepStates = {} } = data;
  const states = Object.values(stepStates);
  const border = change
    ? `border-2 ${CHANGES[change].border}`
    : "border border-control";
  const allComments = Object.values(stepComments).reduce(
    (sum, count) => sum + count,
    nodeComments,
  );
  return (
    <div
      className={`w-80 rounded-xl bg-surface shadow-sm ${
        selected ? "border border-accent outline-2 outline-accent" : border
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="size-3! border-2! border-surface! bg-edge!"
      />
      <div className="flex h-20 items-center gap-3 px-4">
        <NodeIcon type={node.type} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold" title={node.title}>
            {node.title}
          </div>
          <div className="text-sm text-muted">
            {NODE_KINDS[node.type].label} · {progress(steps.length, states)}
          </div>
        </div>
        <ChangeLabel change={change} />
        <CommentCount count={allComments} />
        <button
          type="button"
          className="nodrag flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-hover"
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
        <div className="border-t border-line px-4 py-3">
          {node.description && (
            <p className="mb-3 text-sm text-muted">
              <Explained text={node.description} />
            </p>
          )}
          <ol className="space-y-1">
            {steps.map((step) => (
              <li
                key={step.id}
                data-step={step.id}
                className={`relative -mx-2 rounded-md py-1 pr-2 ${
                  selectedStep === step.id
                    ? "border-l-4 border-accent bg-selected pl-1"
                    : "pl-2 hover:bg-hover"
                }`}
              >
                {/* Covers the row, but glossary terms in the text sit above it. */}
                <button
                  type="button"
                  aria-pressed={selectedStep === step.id}
                  aria-label={`${step.id} ${step.text}`}
                  className="nodrag absolute inset-0 rounded-md"
                  onClick={(event) => {
                    event.stopPropagation();
                    onSelectStep(step.id);
                  }}
                />
                <span className="flex items-center justify-between gap-2 font-mono text-xs text-muted">
                  {step.id}
                  <ChangeLabel change={stepChanges[step.id]} />
                  <StateLabel state={stepStates[step.id]} />
                  <CommentCount count={stepComments[step.id] ?? 0} />
                </span>
                <span
                  className={`block text-sm ${stepChanges[step.id] === "removed" ? "line-through" : ""}`}
                >
                  <Explained text={step.text} />
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      <Handle
        type="source"
        position={Position.Bottom}
        className="size-3! border-2! border-surface! bg-edge!"
      />
    </div>
  );
}

import type { PlanLink } from "@planner/schema";
import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
} from "@xyflow/react";

export type PlanFlowEdge = Edge<{ link: PlanLink }, "plan">;

export function PlanLinkLine(props: EdgeProps<PlanFlowEdge>) {
  const { data, markerEnd, selected } = props;
  const [path, labelX, labelY] = getBezierPath(props);
  const label = data?.link.label;
  return (
    <>
      <BaseEdge
        path={path}
        {...(markerEnd && { markerEnd })}
        className={
          selected
            ? "stroke-blue-500! stroke-2!"
            : "stroke-stone-400! stroke-[1.5]! dark:stroke-stone-500!"
        }
      />
      {label && (
        <EdgeLabelRenderer>
          <div
            className="nodrag nopan absolute max-w-56 rounded-md bg-stone-50 px-2 py-0.5 text-center text-sm text-stone-700 dark:bg-stone-950 dark:text-stone-300"
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

import type { Change, PlanLink } from "@planner/schema";
import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getBezierPath,
} from "@xyflow/react";
import { CommentCount } from "../comments/CommentCount.tsx";
import { CHANGES, ChangeLabel } from "./changes.tsx";

export type PlanFlowEdge = Edge<
  {
    link: PlanLink;
    onSelectLink: (linkId: string) => void;
    comments: number;
    change?: Change | undefined;
  },
  "plan"
>;

export function PlanLinkLine(props: EdgeProps<PlanFlowEdge>) {
  const { data, markerEnd, selected } = props;
  const [path, labelX, labelY] = getBezierPath(props);
  const label = data?.link.label;
  const onSelectLink = data?.onSelectLink;
  const comments = data?.comments ?? 0;
  const change = data?.change;
  const line = change
    ? `stroke-2! ${CHANGES[change].line}`
    : "stroke-edge! stroke-[1.5]!";
  return (
    <>
      <BaseEdge
        path={path}
        {...(markerEnd && { markerEnd })}
        className={selected ? "stroke-accent! stroke-3!" : line}
      />
      {(label || comments > 0 || change) && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onClick={() => onSelectLink?.(props.id)}
            className="nodrag nopan pointer-events-auto absolute max-w-56 rounded-md bg-page px-2 py-0.5 text-center text-sm text-ink"
            style={{
              // The canvas lifts a selected line, so its label goes above it.
              ...(selected && { zIndex: 1001 }),
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
            }}
          >
            {label} <ChangeLabel change={change} />{" "}
            <CommentCount count={comments} />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

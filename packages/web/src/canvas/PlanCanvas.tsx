import type { Plan } from "@planner/schema";
import {
  Background,
  Controls,
  type FitViewOptions,
  MarkerType,
  type NodeChangeset,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isTarget, type Target } from "../target.ts";
import { makeRoom, positionsOf } from "./layout.ts";
import { type PlanFlowEdge, PlanLinkLine } from "./PlanLinkLine.tsx";
import { type PlanFlowNode, PlanNodeCard } from "./PlanNodeCard.tsx";

const nodeTypes = { plan: PlanNodeCard };
const edgeTypes = { plan: PlanLinkLine };
const markerEnd = {
  type: MarkerType.ArrowClosed,
  color: "#8c857f",
  width: 18,
  height: 18,
};
export const fitOptions: FitViewOptions = { maxZoom: 1, padding: "8%" };

type Size = { width: number; height: number };

export type PlanCanvasProps = {
  plan: Plan;
  selected: Target | null;
  onSelect: (target: Target | null) => void;
  /** Set to a new object to bring that item to the centre. */
  focus: Target | null;
};

// canvas.VIEW.1
export function PlanCanvas({
  plan,
  selected,
  onSelect,
  focus,
}: PlanCanvasProps) {
  const flow = useReactFlow();
  const [sizes, setSizes] = useState<Record<string, Size>>({});

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const onToggle = useCallback((nodeId: string) => {
    setExpanded((old) => {
      const next = new Set(old);
      if (!next.delete(nodeId)) next.add(nodeId);
      return next;
    });
  }, []);

  const onSelectStep = useCallback(
    (id: string) => onSelect({ kind: "step", id }),
    [onSelect],
  );
  const selectedStep = selected?.kind === "step" ? selected.id : null;

  const saved = useMemo(() => positionsOf(plan), [plan]);

  const shown = useMemo(() => {
    const heights = Object.fromEntries(
      Object.entries(sizes).map(([id, size]) => [id, size.height]),
    );
    return makeRoom(saved, heights);
  }, [saved, sizes]);

  const nodes = useMemo(
    () =>
      plan.nodes.map((node): PlanFlowNode => {
        const measured = sizes[node.id];
        return {
          id: node.id,
          type: "plan",
          position: shown[node.id] ?? { x: 0, y: 0 },
          data: {
            node,
            steps: plan.steps.filter(
              (step) => step.nodeId === node.id && !step.retired,
            ),
            expanded: expanded.has(node.id),
            onToggle,
            selectedStep,
            onSelectStep,
          },
          selected: isTarget(selected, "node", node.id),
          ...(measured && { measured }),
        };
      }),
    [
      plan,
      sizes,
      shown,
      expanded,
      onToggle,
      selected,
      selectedStep,
      onSelectStep,
    ],
  );

  const edges = useMemo(
    () =>
      plan.links.map(
        (link): PlanFlowEdge => ({
          id: link.id,
          type: "plan",
          source: link.from,
          target: link.to,
          data: { link },
          selected: isTarget(selected, "link", link.id),
          markerEnd,
        }),
      ),
    [plan.links, selected],
  );

  // canvas.OUTLINE.1
  const centred = useRef<Target | null>(null);
  const focusedStep =
    focus?.kind === "step"
      ? plan.steps.find((step) => step.id === focus.id)
      : undefined;
  const nodeToOpen = focusedStep?.nodeId;

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new focus on the same node must open it again
  useEffect(() => {
    if (nodeToOpen) setExpanded((old) => new Set(old).add(nodeToOpen));
  }, [focus, nodeToOpen]);

  // Opening a node moves others, so this waits until positions settle.
  // biome-ignore lint/correctness/useExhaustiveDependencies: nodes restarts the wait
  useEffect(() => {
    if (!focus || centred.current === focus) return;
    const timer = setTimeout(() => {
      const id = CSS.escape(focus.id);
      const element = document.querySelector(
        focus.kind === "step"
          ? `[data-step="${id}"]`
          : `.react-flow__node[data-id="${id}"]`,
      );
      centred.current = focus;
      if (!element) return;
      const box = element.getBoundingClientRect();
      const centre = flow.screenToFlowPosition({
        x: box.x + box.width / 2,
        y: box.y + box.height / 2,
      });
      flow.setCenter(centre.x, centre.y, {
        zoom: Math.max(flow.getZoom(), 0.9),
      });
    }, 60);
    return () => clearTimeout(timer);
  }, [focus, nodes, flow]);

  function onNodesChange(changes: NodeChangeset<PlanFlowNode>) {
    const measured = changes
      .getByType("dimensions")
      .flatMap(({ id, dimensions }) => (dimensions ? [[id, dimensions]] : []));
    if (measured.length > 0) {
      setSizes((old) => ({ ...old, ...Object.fromEntries(measured) }));
    }
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onNodeClick={(_, node) => onSelect({ kind: "node", id: node.id })}
      onEdgeClick={(_, edge) => onSelect({ kind: "link", id: edge.id })}
      onPaneClick={() => onSelect(null)}
      deleteKeyCode={null}
      selectionKeyCode={null}
      multiSelectionKeyCode={null}
      fitView
      fitViewOptions={fitOptions}
      minZoom={0.1}
    >
      <Background />
      <Controls showInteractive={false} fitViewOptions={fitOptions} />
    </ReactFlow>
  );
}

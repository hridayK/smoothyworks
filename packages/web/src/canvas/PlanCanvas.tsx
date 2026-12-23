import type { Plan } from "@planner/schema";
import {
  Background,
  Controls,
  type FitViewOptions,
  MarkerType,
  type NodeChangeset,
  ReactFlow,
} from "@xyflow/react";
import { useCallback, useMemo, useState } from "react";
import { makeRoom, type Positions } from "./layout.ts";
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
const fitOptions: FitViewOptions = { maxZoom: 1, padding: "8%" };

type Size = { width: number; height: number };

export type PlanCanvasProps = { plan: Plan };

// canvas.VIEW.1
export function PlanCanvas({ plan }: PlanCanvasProps) {
  const [sizes, setSizes] = useState<Record<string, Size>>({});

  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const onToggle = useCallback((nodeId: string) => {
    setExpanded((old) => {
      const next = new Set(old);
      if (!next.delete(nodeId)) next.add(nodeId);
      return next;
    });
  }, []);

  const saved = useMemo(
    (): Positions =>
      Object.fromEntries(
        plan.nodes.map(({ id }) => [id, plan.layout[id] ?? { x: 0, y: 0 }]),
      ),
    [plan.nodes, plan.layout],
  );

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
          },
          ...(measured && { measured }),
        };
      }),
    [plan, sizes, shown, expanded, onToggle],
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
          markerEnd,
        }),
      ),
    [plan.links],
  );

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
      fitView
      fitViewOptions={fitOptions}
      minZoom={0.1}
    >
      <Background />
      <Controls showInteractive={false} fitViewOptions={fitOptions} />
    </ReactFlow>
  );
}

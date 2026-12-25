import type { ItemChange, Plan, StepTrace, Thread } from "@planner/schema";
import {
  Background,
  Controls,
  type EdgeChangeset,
  type FitViewOptions,
  MarkerType,
  type NodeChangeset,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openCount } from "../comments/threads.ts";
import { useNarrow } from "../narrow.ts";
import { isTarget, type Target } from "../target.ts";
import { makeRoom, type Point, positionsOf } from "./layout.ts";
import { type PlanFlowEdge, PlanLinkLine } from "./PlanLinkLine.tsx";
import { type PlanFlowNode, PlanNodeCard } from "./PlanNodeCard.tsx";

const nodeTypes = { plan: PlanNodeCard };
const edgeTypes = { plan: PlanLinkLine };
const markerEnd = {
  type: MarkerType.ArrowClosed,
  // Leaves the colour to --xy-edge-stroke in styles.css.
  color: null,
  width: 18,
  height: 18,
};
export const fitOptions: FitViewOptions = { maxZoom: 1, padding: "8%" };

type Size = { width: number; height: number };

export type PlanCanvasProps = {
  plan: Plan;
  threads: Thread[];
  selected: Target | null;
  onSelect: (target: Target | null) => void;
  /** Set to a new object to bring that item to the centre. */
  focus: Target | null;
  onMove: (nodeId: string, to: Point) => void;
  onConnect: (from: string, to: string) => void;
  canConnect: (from: string, to: string) => boolean;
  /** Marks what changed. The plan can then be looked at, but not edited. */
  changes?: ItemChange[];
  /** What the code has for each step, when that is known. */
  traces?: Record<string, StepTrace> | undefined;
};

const NO_CHANGES: ItemChange[] = [];

function nodesWithStepChanges(plan: Plan, changes: ItemChange[]) {
  const steps = new Set(
    changes.filter(({ kind }) => kind === "step").map(({ id }) => id),
  );
  return new Set(
    plan.steps.flatMap(({ id, nodeId }) =>
      nodeId && steps.has(id) ? [nodeId] : [],
    ),
  );
}

// canvas.VIEW.1
export function PlanCanvas({
  plan,
  threads,
  selected,
  onSelect,
  focus,
  onMove,
  onConnect,
  canConnect,
  changes = NO_CHANGES,
  traces,
}: PlanCanvasProps) {
  // A finger that moves the canvas would often move a node instead.
  const editable = !useNarrow() && changes === NO_CHANGES;
  const flow = useReactFlow();
  const [sizes, setSizes] = useState<Record<string, Size>>({});

  const [drag, setDrag] = useState<{ id: string; at: Point } | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() =>
    nodesWithStepChanges(plan, changes),
  );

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
  const onSelectLink = useCallback(
    (id: string) => onSelect({ kind: "link", id }),
    [onSelect],
  );
  const selectedStep = selected?.kind === "step" ? selected.id : null;

  const changeOf = useMemo(() => {
    const known = new Map(
      changes.map(({ kind, id, change }) => [`${kind}:${id}`, change]),
    );
    return (kind: ItemChange["kind"], id: string) => known.get(`${kind}:${id}`);
  }, [changes]);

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
        const steps = plan.steps.filter(
          (step) => step.nodeId === node.id && !step.retired,
        );
        return {
          id: node.id,
          type: "plan",
          position: (drag?.id === node.id ? drag.at : shown[node.id]) ?? {
            x: 0,
            y: 0,
          },
          data: {
            node,
            steps,
            nodeComments: openCount(threads, "node", node.id),
            stepComments: Object.fromEntries(
              steps.map(({ id }) => [id, openCount(threads, "step", id)]),
            ),
            change: changeOf("node", node.id),
            stepChanges: Object.fromEntries(
              steps.flatMap(({ id }) => {
                const change = changeOf("step", id);
                return change ? [[id, change]] : [];
              }),
            ),
            stepStates:
              traces &&
              Object.fromEntries(
                steps.map(({ id }) => [id, traces[id]?.state]),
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
      threads,
      sizes,
      shown,
      drag,
      expanded,
      onToggle,
      selected,
      selectedStep,
      onSelectStep,
      changeOf,
      traces,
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
          data: {
            link,
            onSelectLink,
            comments: openCount(threads, "link", link.id),
            change: changeOf("link", link.id),
          },
          selected: isTarget(selected, "link", link.id),
          markerEnd,
        }),
      ),
    [plan.links, threads, selected, onSelectLink, changeOf],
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
    for (const change of changes.getByType("select")) {
      if (change.selected) onSelect({ kind: "node", id: change.id });
    }
    // A drag is shown at once but saved as one edit, when it ends.
    for (const { id, position, dragging } of changes.getByType("position")) {
      if (dragging) {
        if (position) setDrag({ id, at: position });
        continue;
      }
      const end = position ?? (drag?.id === id ? drag.at : undefined);
      const start = shown[id];
      if (end && (end.x !== start?.x || end.y !== start.y)) onMove(id, end);
      setDrag(null);
    }
  }

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      onNodesChange={onNodesChange}
      onEdgesChange={(changes: EdgeChangeset<PlanFlowEdge>) => {
        for (const change of changes.getByType("select")) {
          if (change.selected) onSelect({ kind: "link", id: change.id });
        }
      }}
      onConnect={({ source, target }) => onConnect(source, target)}
      isValidConnection={({ source, target }) => canConnect(source, target)}
      onNodeClick={(_, node) => onSelect({ kind: "node", id: node.id })}
      onEdgeClick={(_, edge) => onSelect({ kind: "link", id: edge.id })}
      onPaneClick={() => onSelect(null)}
      nodesDraggable={editable}
      nodesConnectable={editable}
      elevateNodesOnSelect={false}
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

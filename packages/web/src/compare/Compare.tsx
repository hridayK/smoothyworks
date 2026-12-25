import {
  diffPlans,
  type ItemChange,
  mergePlans,
  type Plan,
  type RevisionSummary,
} from "@planner/schema";
import { useQuery } from "@tanstack/react-query";
import { ReactFlowProvider } from "@xyflow/react";
import { useMemo, useState } from "react";
import { api, messageOf } from "../api.ts";
import { ChangeLabel } from "../canvas/changes.tsx";
import { PlanCanvas } from "../canvas/PlanCanvas.tsx";
import type { Target } from "../target.ts";
import { Choice } from "../ui.tsx";

const DRAFT = "draft";

type CompareProps = {
  /** Newest first. */
  revisions: RevisionSummary[];
  /** The draft, when it differs from the newest revision. */
  draft: Plan | null;
};

function useRevision(id: string) {
  return useQuery({
    queryKey: ["revision", id],
    queryFn: () => api.revision(id),
    enabled: id !== DRAFT,
    staleTime: Number.POSITIVE_INFINITY, // Revisions never change.
  });
}

// approve.DIFF.1
/** Two versions of a plan, drawn as one with the differences marked. */
export function Compare({ revisions, draft }: CompareProps) {
  const versions = [
    ...(draft ? [{ value: DRAFT, label: "Draft" }] : []),
    ...revisions.map(({ id, number }) => ({
      value: id,
      label: `Revision ${number}`,
    })),
  ];
  const [newer, setNewer] = useState(versions[0]?.value ?? DRAFT);
  const [older, setOlder] = useState(versions[1]?.value ?? DRAFT);
  const before = useRevision(older);
  const after = useRevision(newer);
  const oldPlan = older === DRAFT ? draft : before.data?.plan;
  const newPlan = newer === DRAFT ? draft : after.data?.plan;
  const error = before.error ?? after.error;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-4 border-b border-line px-4 py-2">
        <Choice
          label="From"
          value={older}
          options={versions}
          onChange={setOlder}
        />
        <Choice
          label="To"
          value={newer}
          options={versions}
          onChange={setNewer}
        />
      </div>
      {error && (
        <p role="alert" className="p-4">
          {messageOf(error)}
        </p>
      )}
      {oldPlan && newPlan && (
        <ReactFlowProvider key={`${older} ${newer}`}>
          <Differences before={oldPlan} after={newPlan} />
        </ReactFlowProvider>
      )}
    </div>
  );
}

const nothing = () => {};

function Differences({ before, after }: { before: Plan; after: Plan }) {
  const changes = useMemo(() => diffPlans(before, after), [before, after]);
  const merged = useMemo(() => mergePlans(before, after), [before, after]);
  const [selected, setSelected] = useState<Target | null>(null);
  const [focus, setFocus] = useState<Target | null>(null);
  return (
    <div className="flex min-h-0 flex-1 max-md:flex-col">
      <main className="min-h-0 min-w-0 flex-1">
        <PlanCanvas
          plan={merged}
          threads={[]}
          selected={selected}
          onSelect={setSelected}
          focus={focus}
          onMove={nothing}
          onConnect={nothing}
          canConnect={() => false}
          changes={changes}
        />
      </main>
      <aside
        aria-label="Changes"
        className="w-96 shrink-0 space-y-4 overflow-y-auto border-l border-line p-4 max-md:h-1/2 max-md:w-full max-md:border-t max-md:border-l-0"
      >
        <h2 className="font-semibold">
          {changes.length === 1 ? "1 change" : `${changes.length} changes`}
        </h2>
        {changes.length === 0 && (
          <p className="text-sm text-muted">Both versions say the same.</p>
        )}
        <ul className="space-y-4">
          {changes.map((item) => (
            <li key={`${item.kind}:${item.id}`} className="space-y-1 text-sm">
              <OneChange
                item={item}
                onShow={(target) => {
                  setSelected(target);
                  setFocus(target);
                }}
              />
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

const KINDS: Record<ItemChange["kind"], string> = {
  plan: "Plan",
  node: "Node",
  link: "Link",
  step: "Step",
  decision: "Decision",
};

type OneChangeProps = { item: ItemChange; onShow: (target: Target) => void };

function OneChange({ item, onShow }: OneChangeProps) {
  const { kind, id, change, label, fields } = item;
  const words = fields.some(({ after }) => after === label) ? null : label;
  return (
    <>
      <div className="flex items-center gap-2">
        <ChangeLabel change={change} />
        <span className="text-muted">{KINDS[kind]}</span>
        {kind === "step" && <span className="font-mono text-xs">{id}</span>}
      </div>
      {words &&
        (kind === "plan" || kind === "decision" ? (
          <p>{words}</p>
        ) : (
          <button
            type="button"
            className="text-left underline"
            onClick={() => onShow({ kind, id })}
          >
            {words}
          </button>
        ))}
      {fields.map(({ name, before, after }) => (
        <div key={name}>
          <span className="block text-xs text-muted">{name}</span>
          <del className="block whitespace-pre-wrap rounded bg-removed px-2 py-1 text-on-removed">
            {before || "Empty"}
          </del>
          <ins className="mt-1 block whitespace-pre-wrap rounded bg-added px-2 py-1 text-on-added no-underline">
            {after || "Empty"}
          </ins>
        </div>
      ))}
    </>
  );
}

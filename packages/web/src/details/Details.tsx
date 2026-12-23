import {
  NODE_TYPES,
  type NodeType,
  type Plan,
  type Thread,
} from "@planner/schema";
import { NODE_KINDS } from "../canvas/nodeKinds.tsx";
import { Comments } from "../comments/Comments.tsx";
import {
  addLink,
  canConnect,
  deleteLink,
  deleteNode,
  retireStep,
  updateLink,
  updateNode,
  updateStep,
} from "../edit/edits.ts";
import type { Target } from "../target.ts";
import { Button, Choice, Field } from "../ui.tsx";
import { AddStep } from "./AddStep.tsx";

type DetailsProps = {
  plan: Plan;
  selected: Target | null;
  onSelect: (target: Target | null) => void;
  onEdit: (change: (plan: Plan) => Plan) => void;
  threads: Thread[];
  onComment: (change: (threads: Thread[]) => Thread[]) => void;
};

/** The right-hand panel, for whatever is selected on the canvas. */
export function Details(props: DetailsProps) {
  const { selected } = props;
  return (
    <aside
      aria-label="Details"
      className="w-80 shrink-0 space-y-5 overflow-y-auto border-l border-stone-200 p-4 dark:border-stone-800"
      key={selected ? `${selected.kind}:${selected.id}` : "plan"}
    >
      <Content {...props} />
      {selected && (
        <Comments
          target={selected}
          threads={props.threads}
          onChange={props.onComment}
        />
      )}
    </aside>
  );
}

function Content({ plan, selected, onSelect, onEdit }: DetailsProps) {
  const titleOf = (id: string) =>
    plan.nodes.find((node) => node.id === id)?.title ?? id;

  const node =
    selected?.kind === "node" &&
    plan.nodes.find((item) => item.id === selected.id);
  if (node) {
    const targets = plan.nodes.filter((to) => canConnect(plan, node.id, to.id));
    return (
      <>
        <h2 className="font-semibold">Node</h2>
        <Field
          label="Title"
          value={node.title}
          onCommit={(title) => onEdit((p) => updateNode(p, node.id, { title }))}
        />
        <Choice
          label="Type"
          value={node.type}
          options={NODE_TYPES.map((type) => ({
            value: type,
            label: NODE_KINDS[type].label,
          }))}
          onChange={(type) =>
            onEdit((p) => updateNode(p, node.id, { type: type as NodeType }))
          }
        />
        <Field
          label="Description"
          value={node.description}
          multiline
          onCommit={(description) =>
            onEdit((p) => updateNode(p, node.id, { description }))
          }
        />
        {targets.length > 0 && (
          <Choice
            label="Connect to"
            value=""
            options={[
              { value: "", label: "Choose a node" },
              ...targets.map((to) => ({ value: to.id, label: to.title })),
            ]}
            onChange={(to) => {
              if (!to) return;
              const id = `link-${crypto.randomUUID()}`;
              onEdit((p) => addLink(p, id, node.id, to));
              onSelect({ kind: "link", id });
            }}
          />
        )}
        <Button
          onClick={() => {
            onEdit((p) => deleteNode(p, node.id));
            onSelect(null);
          }}
        >
          Delete node
        </Button>
        <hr className="border-stone-200 dark:border-stone-800" />
        <AddStep plan={plan} nodeId={node.id} onEdit={onEdit} />
      </>
    );
  }

  const link =
    selected?.kind === "link" &&
    plan.links.find((item) => item.id === selected.id);
  if (link) {
    return (
      <>
        <h2 className="font-semibold">Link</h2>
        <p className="text-sm">
          From {titleOf(link.from)} to {titleOf(link.to)}
        </p>
        <Field
          label="Label"
          value={link.label}
          onCommit={(label) => onEdit((p) => updateLink(p, link.id, { label }))}
        />
        <Button
          onClick={() => {
            onEdit((p) => deleteLink(p, link.id));
            onSelect(null);
          }}
        >
          Delete link
        </Button>
      </>
    );
  }

  const step =
    selected?.kind === "step" &&
    plan.steps.find((item) => item.id === selected.id);
  if (step) {
    return (
      <>
        <h2 className="font-semibold">
          {step.retired ? "Retired step" : "Step"}
        </h2>
        <p className="font-mono text-sm break-all">{step.id}</p>
        {step.retired ? (
          <p className="text-sm">{step.text}</p>
        ) : (
          <>
            <Field
              label="What the code should do"
              value={step.text}
              multiline
              onCommit={(text) => onEdit((p) => updateStep(p, step.id, text))}
            />
            <Button onClick={() => onEdit((p) => retireStep(p, step.id))}>
              Retire step
            </Button>
          </>
        )}
      </>
    );
  }

  return (
    <>
      <h2 className="font-semibold">About this plan</h2>
      <p className="text-sm">{plan.summary}</p>
      {plan.decisions.length > 0 && (
        <h3 className="font-semibold">Decisions</h3>
      )}
      {plan.decisions.map((decision) => (
        <section key={decision.id} className="space-y-2 text-sm">
          <h4 className="font-medium">Use {decision.choice}</h4>
          <p>{decision.reason}</p>
          {decision.rejected.map(({ option, why }) => (
            <p key={option} className="text-stone-600 dark:text-stone-400">
              <span className="font-medium">{option} rejected:</span> {why}
            </p>
          ))}
        </section>
      ))}
    </>
  );
}

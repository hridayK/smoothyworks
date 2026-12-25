import {
  type GlossaryTerm,
  type NewTerm,
  nameKey,
  type TermSuggestion,
} from "@planner/schema";
import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { api } from "../api.ts";
import { Button, inputClass } from "../ui.tsx";

/** Each resolves to false when it did not work, so no text is lost. */
export type GlossaryActions = {
  add: (entry: NewTerm) => Promise<boolean>;
  update: (term: GlossaryTerm, entry: NewTerm) => Promise<boolean>;
  remove: (term: GlossaryTerm) => Promise<boolean>;
  accept: (term: TermSuggestion) => Promise<boolean>;
  dismiss: (term: TermSuggestion) => Promise<boolean>;
};

type GlossaryPanelProps = {
  terms: GlossaryTerm[];
  suggestions: TermSuggestion[];
  actions: GlossaryActions;
};

// glossary.VIEW.1
/** Every term of the project, in place of the details of the selection. */
export function GlossaryPanel({
  terms,
  suggestions,
  actions,
}: GlossaryPanelProps) {
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const wanted = nameKey(query);
  const found = terms.filter(({ term, meaning, otherNames }) =>
    [term, meaning, ...otherNames].some((text) =>
      nameKey(text).includes(wanted),
    ),
  );
  return (
    <aside
      aria-label="Glossary"
      className="w-80 shrink-0 phone:shrink space-y-4 overflow-y-auto border-l border-line p-4"
    >
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Glossary</h2>
        {!adding && <Button onClick={() => setAdding(true)}>Add term</Button>}
      </div>
      {adding && (
        <TermForm
          action="Add"
          onSave={actions.add}
          onDone={() => setAdding(false)}
        />
      )}
      {suggestions.length > 0 && (
        <Suggestions suggestions={suggestions} actions={actions} />
      )}
      {terms.length === 0 ? (
        <p className="text-sm text-muted">
          No terms yet. Add words that may be unclear on a first read. They are
          underlined in every plan of this project.
        </p>
      ) : (
        <input
          type="search"
          aria-label="Search the glossary"
          placeholder="Search terms and meanings"
          className={`w-full ${inputClass}`}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      )}
      {terms.length > 0 && found.length === 0 && (
        <p className="text-sm text-muted">Nothing matches this search.</p>
      )}
      <ul className="space-y-4 text-sm">
        {found.map((term) => (
          <li key={term.id}>
            {editing === term.id ? (
              <TermForm
                action="Save"
                term={term}
                onSave={(entry) => actions.update(term, entry)}
                onDone={() => setEditing(null)}
                onDelete={() => actions.remove(term)}
              />
            ) : (
              <div className="flex items-start gap-2">
                <div className="mr-auto min-w-0">
                  <h3 className="font-semibold">{term.term}</h3>
                  {term.otherNames.length > 0 && (
                    <p className="text-muted">
                      Also: {term.otherNames.join(", ")}
                    </p>
                  )}
                  <p className="whitespace-pre-wrap">{term.meaning}</p>
                </div>
                <Button
                  aria-label={`Edit ${term.term}`}
                  onClick={() => setEditing(term.id)}
                >
                  Edit
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </aside>
  );
}

// glossary.AGENT.1
/** Terms from agents. They explain nothing until a person accepts them. */
function Suggestions({
  suggestions,
  actions,
}: Pick<GlossaryPanelProps, "suggestions" | "actions">) {
  return (
    <section
      aria-label="Suggested terms"
      className="space-y-3 rounded-lg border border-line p-3 text-sm"
    >
      <h3 className="font-semibold">Suggested</h3>
      <ul className="space-y-4">
        {suggestions.map((term) => (
          <li key={term.id} className="space-y-1">
            <h4 className="font-medium">{term.term}</h4>
            {term.otherNames.length > 0 && (
              <p className="text-muted">Also: {term.otherNames.join(", ")}</p>
            )}
            <p className="whitespace-pre-wrap">{term.meaning}</p>
            <p className="text-xs text-muted">From {term.suggestedBy}</p>
            <div className="flex gap-2 pt-1">
              <Button
                aria-label={`Accept ${term.term}`}
                onClick={() => actions.accept(term)}
              >
                Accept
              </Button>
              <Button
                aria-label={`Dismiss ${term.term}`}
                onClick={() => actions.dismiss(term)}
              >
                Dismiss
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

type TermFormProps = {
  action: string;
  term?: GlossaryTerm;
  onSave: (entry: NewTerm) => Promise<boolean>;
  onDone: () => void;
  onDelete?: () => Promise<boolean>;
};

function TermForm({ action, term, onSave, onDone, onDelete }: TermFormProps) {
  const [name, setName] = useState(term?.term ?? "");
  const [meaning, setMeaning] = useState(term?.meaning ?? "");
  const [others, setOthers] = useState(term?.otherNames.join(", ") ?? "");

  async function submit(event: FormEvent) {
    event.preventDefault();
    const otherNames = others
      .split(",")
      .map((other) => other.trim())
      .filter(Boolean);
    if (await onSave({ term: name, meaning, otherNames })) onDone();
  }

  async function remove() {
    if (!window.confirm(`Delete "${term?.term}" from the glossary?`)) return;
    if (await onDelete?.()) onDone();
  }

  const box = `mt-1 block w-full font-normal ${inputClass}`;
  return (
    <form
      onSubmit={submit}
      aria-label={term ? `Edit ${term.term}` : "New term"}
      className="space-y-3 rounded-lg border border-line p-3 text-sm"
    >
      <label className="block font-medium">
        Term
        <input
          className={box}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="block font-medium">
        Meaning
        <textarea
          className={box}
          rows={3}
          value={meaning}
          onChange={(event) => setMeaning(event.target.value)}
        />
      </label>
      <label className="block font-medium">
        Other names, separated by commas
        <input
          className={box}
          value={others}
          onChange={(event) => setOthers(event.target.value)}
        />
      </label>
      <div className="flex gap-2">
        <Button type="submit" disabled={!name.trim() || !meaning.trim()}>
          {action}
        </Button>
        <Button onClick={onDone}>Cancel</Button>
        {onDelete && (
          <Button className="ml-auto" onClick={remove}>
            Delete
          </Button>
        )}
      </div>
      {term && <EarlierMeanings term={term} />}
    </form>
  );
}

function EarlierMeanings({ term }: { term: GlossaryTerm }) {
  const { data = [] } = useQuery({
    queryKey: ["glossary-history", term.id, term.version],
    queryFn: () => api.termHistory(term.id),
  });
  const earlier = data.flatMap(({ id, createdAt, detail }) => {
    const from = detail.from as NewTerm | undefined;
    return from ? [{ id, createdAt, ...from }] : [];
  });
  if (earlier.length === 0) return null;
  return (
    <section aria-label="Earlier meanings" className="space-y-2">
      <h4 className="font-medium">Earlier meanings</h4>
      <ul className="space-y-2">
        {earlier.map((old) => (
          <li key={old.id}>
            <span className="block text-xs text-muted">
              {old.term}, until{" "}
              {new Date(old.createdAt).toLocaleDateString([], {
                dateStyle: "medium",
              })}
            </span>
            {old.meaning}
          </li>
        ))}
      </ul>
    </section>
  );
}

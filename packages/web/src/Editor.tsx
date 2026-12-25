import {
  type GlossaryTerm,
  type PlanView,
  type RevisionSummary,
  requestedChanges,
  type TermSuggestion,
} from "@planner/schema";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useReactFlow } from "@xyflow/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ApiError, api, messageOf } from "./api.ts";
import { autoLayout, NODE_HEIGHT, NODE_WIDTH } from "./canvas/layout.ts";
import { fitOptions, PlanCanvas } from "./canvas/PlanCanvas.tsx";
import { Write } from "./comments/Comments.tsx";
import { Compare } from "./compare/Compare.tsx";
import { Details } from "./details/Details.tsx";
import {
  DraftSaver,
  type SaveStatus,
  saveOnLeaving,
} from "./edit/draftSaver.ts";
import {
  addLink,
  addNode,
  canConnect,
  deleteLink,
  deleteNode,
  moveNode,
} from "./edit/edits.ts";
import { useHistory } from "./edit/history.ts";
import { GlossaryProvider } from "./glossary/Explained.tsx";
import { GlossaryPanel } from "./glossary/GlossaryPanel.tsx";
import { MoreMenu } from "./MoreMenu.tsx";
import { useNarrow } from "./narrow.ts";
import { newId } from "./newId.ts";
import { Outline } from "./outline/Outline.tsx";
import { download } from "./planFiles.ts";
import { planText } from "./planText.ts";
import { SidePanel, usePanel } from "./SidePanel.tsx";
import type { Target } from "./target.ts";
import { ThemePicker } from "./theme/ThemePicker.tsx";
import { approvalWarning } from "./trace/warning.ts";
import { Alert, Button, Link } from "./ui.tsx";

type EditorProps = {
  view: PlanView;
  /** Shows the plan again as the server has it now. */
  onReload: () => Promise<void>;
};

const NO_TERMS: GlossaryTerm[] = [];
const NO_SUGGESTIONS: TermSuggestion[] = [];

const SAVE_LABEL: Record<SaveStatus, string> = {
  saved: "Saved",
  saving: "Saving",
  offline: "Not saved. Trying again.",
  conflict: "Not saved",
};

function revisionLabel({ revisions, changed, threads }: PlanView): string {
  const [newest] = revisions;
  if (!newest) return "Not submitted yet";
  if (changed) return `Edited since revision ${newest.number}`;
  if (requestedChanges(threads, newest.id)) {
    return `Revision ${newest.number}, changes requested`;
  }
  const by = newest.approvals.map(({ approver }) => approver).join(", ");
  return `Revision ${newest.number}, ${by ? `approved by ${by}` : "not approved"}`;
}

export function Editor({ view, onReload }: EditorProps) {
  const { id: planId, threads } = view;
  const [newest] = view.revisions;
  const request =
    !view.changed && newest && requestedChanges(threads, newest.id);
  const canApprove =
    !view.changed && newest?.approvals.length === 0 && !request;
  const [requesting, setRequesting] = useState(false);
  // Only the first draft is used. Later ones would undo what is typed here.
  const history = useHistory(view.draft.plan);
  const { present: plan, edit, undo, redo } = history;
  const queries = useQueryClient();
  const refresh = () =>
    queries.invalidateQueries({ queryKey: ["plan", planId] });
  const [saver] = useState(
    () =>
      new DraftSaver({
        ...view.draft,
        send: (version, now) => api.saveDraft(planId, version, now),
        isConflict: (error) =>
          error instanceof ApiError && error.problem.code === "conflict",
      }),
  );
  const saving = useSyncExternalStore(saver.subscribe, () => saver.status);
  const [problem, setProblem] = useState<string | null>(null);
  const [asText, setAsText] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);
  const [comparing, setComparing] = useState(false);
  const narrow = useNarrow();
  const [outlineOpen, setOutlineOpen] = usePanel("outline");
  const [sideOpen, setSideOpen] = usePanel("details");
  const canCompare = view.revisions.length > (view.changed ? 0 : 1);
  const projectId = view.project.id;
  const { data: terms = NO_TERMS } = useQuery({
    queryKey: ["glossary", projectId],
    queryFn: () => api.glossary(projectId),
  });
  const { data: suggestions = NO_SUGGESTIONS } = useQuery({
    queryKey: ["glossary", projectId, "suggestions"],
    queryFn: () => api.suggestions(projectId),
  });
  // Read again when the window gets focus, so it follows edits of the code.
  const { data: trace } = useQuery({
    queryKey: ["trace", planId],
    queryFn: () => api.trace(planId),
  });
  const [approving, setApproving] = useState(false);
  const [selected, setSelected] = useState<Target | null>(null);
  const [focus, setFocus] = useState<Target | null>(null);
  const flow = useReactFlow();

  function goTo(target: Target) {
    setSelected(target);
    setFocus({ ...target });
  }

  function tidy() {
    edit((now) => ({ ...now, layout: autoLayout(now) }));
    requestAnimationFrame(() => flow.fitView(fitOptions));
  }

  function addAtCentre() {
    const box = document.querySelector("main")?.getBoundingClientRect();
    if (!box) return;
    const centre = flow.screenToFlowPosition({
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
    });
    const id = `node-${newId()}`;
    const at = {
      x: centre.x - NODE_WIDTH / 2,
      y: centre.y - NODE_HEIGHT / 2,
    };
    edit((now) => addNode(now, id, at));
    goTo({ kind: "node", id });
  }

  useEffect(() => saver.change(plan), [saver, plan]);

  // Each save can change whether the draft differs from its revision.
  // biome-ignore lint/correctness/useExhaustiveDependencies: refresh is new each time
  useEffect(() => {
    if (saving === "saved") refresh();
  }, [saving]);

  // Saves what is left when leaving for another page of the app, and warns
  // before the browser closes with unsaved work.
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (saver.status !== "saved") event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      saveOnLeaving(planId, saver);
    };
  }, [saver, planId]);

  /** Runs a request, then shows its result or what went wrong. */
  async function attempt(work: () => Promise<unknown>): Promise<boolean> {
    try {
      await work();
      setProblem(null);
      return true;
    } catch (error) {
      setProblem(messageOf(error));
      return false;
    } finally {
      await Promise.all([
        refresh(),
        queries.invalidateQueries({ queryKey: ["glossary", projectId] }),
      ]);
      // Not waited for, because it reads the whole repository.
      queries.invalidateQueries({ queryKey: ["trace", planId] });
    }
  }

  /** Stops what comes next when the last edits could not be saved. */
  async function saveFirst() {
    if (await saver.flush()) return;
    throw new ApiError({
      code: "failed",
      message: "Your last edits are not saved yet, so nothing was done.",
    });
  }

  const submit = () =>
    attempt(async () => {
      await saveFirst();
      await api.submit(planId, saver.version);
    });

  // approve.SIGN.1
  /** Approves what is on screen, which is only possible without new edits. */
  async function approve(revision: RevisionSummary) {
    const open = threads.filter((thread) => !thread.resolved).length;
    setApproving(true);
    let notSaved: string | null = null;
    const done = await attempt(async () => {
      const place = await api.repository(planId);
      const question = approvalWarning(revision.number, open, place);
      if (question && !window.confirm(question)) return;
      await saveFirst();
      notSaved = (await api.approve(revision.id)).problem;
    });
    setApproving(false);
    if (done && notSaved) {
      setProblem(
        `The plan is approved, but could not be saved in the repository. ${notSaved}`,
      );
    }
  }

  async function discard() {
    const question = `Discard every edit since revision ${view.revisions[0]?.number}? This cannot be undone.`;
    if (!window.confirm(question)) return;
    const done = await attempt(async () => {
      await saveFirst();
      await api.discard(planId, saver.version);
    });
    if (done) await onReload();
  }

  useEffect(() => {
    if (comparing) return; // Nothing can be edited then.
    function onKeyDown(event: KeyboardEvent) {
      const at = event.target as HTMLElement;
      if (at.closest("input, textarea, select")) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === "z" && !event.shiftKey) undo();
        else if (key === "y" || key === "z") redo();
        else return;
        event.preventDefault();
        return;
      }
      if (key !== "delete" && key !== "backspace") return;
      const onCanvas = at === document.body || at.closest("main");
      if (!selected || selected.kind === "step" || !onCanvas) return;
      const { id } = selected;
      edit((now) =>
        selected.kind === "node" ? deleteNode(now, id) : deleteLink(now, id),
      );
      setSelected(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [comparing, selected, edit, undo, redo]);

  // canvas.PHONE.1
  /** On a phone the panels cover the canvas, so one opens only when needed. */
  function select(target: Target | null) {
    setSelected(target);
    if (!narrow) return;
    setShowGlossary(false);
    setSideOpen(target !== null);
  }
  function fromOutline(target: Target) {
    goTo(target);
    if (narrow) setOutlineOpen(false);
  }

  const textButton = (
    <Button onClick={() => setAsText(!asText)} disabled={comparing}>
      {asText ? "Show graph" : "Show text"}
    </Button>
  );
  const glossaryButton = (
    <Button
      aria-pressed={showGlossary && sideOpen}
      disabled={asText || comparing}
      onClick={() => {
        // Also opens the panel it is in, when that is hidden.
        setShowGlossary(!sideOpen || !showGlossary);
        setSideOpen(true);
      }}
    >
      Glossary
      {suggestions.length > 0 && `, ${suggestions.length} suggested`}
    </Button>
  );
  const compareButton = view.revisions.length > 0 && (
    <Button
      aria-pressed={comparing}
      disabled={!comparing && !canCompare}
      onClick={() => setComparing(!comparing)}
    >
      Compare
    </Button>
  );
  const discardButton = view.changed && view.revisions.length > 0 && (
    <Button onClick={discard}>Discard edits</Button>
  );

  return (
    <div className="flex h-full flex-col bg-page text-ink">
      <header className="flex items-center gap-2 max-lg:flex-wrap border-b border-line px-4 py-2 max-md:[&>button:not([popovertarget])]:flex-auto max-md:[&>button]:px-2 max-md:[&>button]:whitespace-nowrap">
        {/* canvas.HOME.2 */}
        <Link
          to="/"
          aria-label="All plans"
          title="All plans"
          className="mr-1 flex size-9 shrink-0 items-center justify-center rounded-md border border-control bg-surface hover:bg-hover"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-5 fill-none stroke-current stroke-2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M19 12H5M11 6l-6 6 6 6" />
          </svg>
        </Link>
        <div className="mr-auto min-w-0 max-md:w-[calc(100%-6rem)]">
          <h1 className="truncate font-semibold">{plan.title}</h1>
          <p className="truncate text-xs text-muted">
            {revisionLabel(view)} ·{" "}
            <span role="status">{SAVE_LABEL[saving]}</span>
          </p>
        </div>
        <Button
          className="phone:hidden"
          onClick={undo}
          disabled={comparing || !history.canUndo}
        >
          Undo
        </Button>
        <Button
          className="phone:hidden"
          onClick={redo}
          disabled={comparing || !history.canRedo}
        >
          Redo
        </Button>
        <Button
          className="phone:hidden"
          onClick={addAtCentre}
          disabled={asText || comparing}
        >
          Add node
        </Button>
        <Button
          className="phone:hidden"
          onClick={tidy}
          disabled={asText || comparing}
        >
          Tidy
        </Button>
        <Button
          className="phone:hidden"
          onClick={() => download({ plan, comments: threads })}
        >
          Export
        </Button>
        {narrow ? (
          <>
            <MoreMenu>
              {!asText && textButton}
              {glossaryButton}
              {!comparing && compareButton}
              {discardButton}
              <ThemePicker />
            </MoreMenu>
            {/* The way back to the graph stays in sight. */}
            {asText && textButton}
            {comparing && compareButton}
          </>
        ) : (
          <>
            {textButton}
            {glossaryButton}
            {compareButton}
            {discardButton}
          </>
        )}
        {(view.changed || !newest) && <Button onClick={submit}>Submit</Button>}
        {canApprove && (
          <Button
            aria-expanded={requesting}
            onClick={() => setRequesting(!requesting)}
          >
            Request changes
          </Button>
        )}
        {canApprove && (
          <Button
            onClick={() => approve(newest)}
            disabled={saving !== "saved" || approving}
          >
            Approve
          </Button>
        )}
        {trace?.folder && trace.revision && !trace.saved && (
          <Button onClick={() => attempt(() => api.saveToRepository(planId))}>
            Save to repository
          </Button>
        )}
        {!narrow && <ThemePicker />}
      </header>
      {saving === "conflict" && (
        <Alert message="This plan was changed somewhere else after you opened it. Your edits since then are not saved.">
          <Button onClick={() => download({ plan, comments: threads })}>
            Export my copy
          </Button>
          <Button onClick={onReload}>Load the newest</Button>
        </Alert>
      )}
      {problem && (
        <Alert message={problem}>
          <Button onClick={() => setProblem(null)}>Dismiss</Button>
        </Alert>
      )}
      {canApprove && requesting && (
        <section
          aria-label="Request changes"
          className="space-y-2 border-b border-line bg-surface px-4 py-3"
        >
          <Write
            label={`What should change in revision ${newest.number}?`}
            action="Send request"
            onSend={async (text) => {
              const target = { kind: "revision", id: newest.id } as const;
              const sent = await attempt(() =>
                api.comment(planId, target, text),
              );
              if (sent) setRequesting(false);
              return sent;
            }}
          />
        </section>
      )}
      {request && (
        <section
          aria-label="Changes requested"
          className="flex items-center gap-4 border-b border-line bg-changed max-md:flex-wrap px-4 py-2 text-sm text-on-changed"
        >
          <p className="mr-auto line-clamp-3 whitespace-pre-wrap">
            <span className="font-semibold">You asked for changes:</span>{" "}
            {request.comments[0]?.text}
          </p>
          <p className="shrink-0">Now ask Claude Code to check the plan.</p>
          <Button
            className="shrink-0 text-ink"
            onClick={() => attempt(() => api.resolve(request.id, true))}
          >
            Withdraw
          </Button>
        </section>
      )}
      {comparing ? (
        <GlossaryProvider terms={terms}>
          <Compare
            revisions={view.revisions}
            draft={view.changed ? plan : null}
          />
        </GlossaryProvider>
      ) : asText ? (
        <main className="min-h-0 flex-1 overflow-y-auto">
          <pre className="mx-auto max-w-3xl px-6 py-8 font-sans whitespace-pre-wrap">
            {planText(plan)}
          </pre>
        </main>
      ) : (
        <GlossaryProvider terms={terms}>
          <div className="relative flex min-h-0 flex-1">
            <SidePanel
              side="left"
              label="outline"
              covered={sideOpen}
              open={outlineOpen}
              onChange={setOutlineOpen}
            >
              <Outline plan={plan} selected={selected} onSelect={fromOutline} />
            </SidePanel>
            <main className="min-w-0 flex-1">
              <PlanCanvas
                plan={plan}
                threads={threads}
                selected={selected}
                onSelect={select}
                traces={trace?.steps}
                focus={focus}
                onMove={(id, to) => edit((now) => moveNode(now, id, to))}
                canConnect={(from, to) => canConnect(plan, from, to)}
                onConnect={(from, to) => {
                  const id = `link-${newId()}`;
                  edit((now) => addLink(now, id, from, to));
                  setSelected({ kind: "link", id });
                }}
              />
            </main>
            <SidePanel
              side="right"
              label="side panel"
              covered={outlineOpen && !sideOpen}
              open={sideOpen}
              onChange={setSideOpen}
            >
              {showGlossary ? (
                <GlossaryPanel
                  terms={terms}
                  suggestions={suggestions}
                  actions={{
                    add: (entry) =>
                      attempt(() => api.addTerm(projectId, entry)),
                    update: ({ id, version }, entry) =>
                      attempt(() => api.updateTerm(id, version, entry)),
                    remove: ({ id, version }) =>
                      attempt(() => api.deleteTerm(id, version)),
                    accept: ({ id }) => attempt(() => api.acceptTerm(id)),
                    dismiss: ({ id }) => attempt(() => api.dismissTerm(id)),
                  }}
                />
              ) : (
                <Details
                  plan={plan}
                  selected={selected}
                  onSelect={setSelected}
                  onEdit={edit}
                  threads={threads}
                  revisions={view.revisions}
                  trace={trace}
                  onAccept={(step, seen) =>
                    attempt(() => api.acceptStep(planId, step, seen))
                  }
                  comments={{
                    start: (target, text) =>
                      attempt(() => api.comment(planId, target, text)),
                    reply: (id, text) => attempt(() => api.reply(id, text)),
                    resolve: (id, resolved) =>
                      attempt(() => api.resolve(id, resolved)),
                  }}
                />
              )}
            </SidePanel>
          </div>
        </GlossaryProvider>
      )}
    </div>
  );
}

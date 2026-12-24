import type { RevisionSummary, Target, Thread } from "@planner/schema";
import { type FormEvent, useState } from "react";
import { isTarget } from "../target.ts";
import { Button, inputClass } from "../ui.tsx";

/** Each resolves to false when it did not work, so no text is lost. */
export type CommentActions = {
  start: (target: Target, text: string) => Promise<boolean>;
  reply: (threadId: string, text: string) => Promise<boolean>;
  resolve: (threadId: string, resolved: boolean) => Promise<boolean>;
};

type CommentsProps = {
  target: Target;
  threads: Thread[];
  actions: CommentActions;
};

export function Comments({ target, threads, actions }: CommentsProps) {
  const here = threads.filter((thread) =>
    isTarget(thread.target, target.kind, target.id),
  );
  return (
    <section
      aria-label="Comments"
      className="space-y-4 border-t border-line pt-5"
    >
      <h3 className="font-semibold">Comments</h3>
      {here.map((thread) => (
        <ThreadCard key={thread.id} thread={thread} actions={actions} />
      ))}
      <Write
        label="New comment"
        action="Comment"
        onSend={(text) => actions.start(target, text)}
      />
    </section>
  );
}

// approve.REQUEST.1
/** Every request for changes to the whole plan, with the answers. */
export function Requests({
  revisions,
  threads,
  actions,
}: Omit<CommentsProps, "target"> & { revisions: RevisionSummary[] }) {
  const requests = threads.filter(({ target }) => target.kind === "revision");
  if (requests.length === 0) return null;
  return (
    <section
      aria-label="Requested changes"
      className="space-y-4 border-t border-line pt-5"
    >
      <h3 className="font-semibold">Requested changes</h3>
      {requests.map((thread) => {
        const about = revisions.find(({ id }) => id === thread.target.id);
        return (
          <div key={thread.id} className="space-y-1">
            {about && (
              <p className="text-sm text-muted">Revision {about.number}</p>
            )}
            <ThreadCard thread={thread} actions={actions} />
          </div>
        );
      })}
    </section>
  );
}

function ThreadCard({
  thread,
  actions,
}: {
  thread: Thread;
  actions: CommentActions;
}) {
  return (
    <article className="space-y-3 rounded-lg border border-line p-3 text-sm">
      {thread.comments.map((comment) => (
        <div key={comment.id}>
          <div className="text-xs text-muted">
            {comment.author},{" "}
            {new Date(comment.createdAt).toLocaleString([], {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </div>
          <p className="whitespace-pre-wrap break-words">{comment.text}</p>
        </div>
      ))}
      {thread.resolved ? (
        <div className="flex items-center justify-between">
          <span className="text-muted">Resolved</span>
          <Button onClick={() => actions.resolve(thread.id, false)}>
            Reopen
          </Button>
        </div>
      ) : (
        <>
          <Write
            label="Reply"
            action="Reply"
            onSend={(text) => actions.reply(thread.id, text)}
          />
          <Button onClick={() => actions.resolve(thread.id, true)}>
            Resolve
          </Button>
        </>
      )}
    </article>
  );
}

type WriteProps = {
  label: string;
  action: string;
  onSend: (text: string) => Promise<boolean>;
};

export function Write({ label, action, onSend }: WriteProps) {
  const [text, setText] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    if (await onSend(text.trim())) setText("");
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      <textarea
        aria-label={label}
        placeholder={label}
        rows={2}
        className={`block w-full ${inputClass}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" disabled={!text.trim()}>
        {action}
      </Button>
    </form>
  );
}

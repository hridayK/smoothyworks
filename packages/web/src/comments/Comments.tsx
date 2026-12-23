import type { Comment, Target, Thread } from "@planner/schema";
import { type FormEvent, useState } from "react";
import { isTarget } from "../target.ts";
import { Button } from "../ui.tsx";
import { reply, setResolved, startThread } from "./threads.ts";

type CommentsProps = {
  target: Target;
  threads: Thread[];
  onChange: (change: (threads: Thread[]) => Thread[]) => void;
};

function newComment(text: string): Comment {
  return {
    id: crypto.randomUUID(),
    author: "you",
    createdAt: new Date().toISOString(),
    text,
  };
}

export function Comments({ target, threads, onChange }: CommentsProps) {
  const here = threads.filter((thread) =>
    isTarget(thread.target, target.kind, target.id),
  );
  return (
    <section
      aria-label="Comments"
      className="space-y-4 border-t border-stone-200 pt-5 dark:border-stone-800"
    >
      <h3 className="font-semibold">Comments</h3>
      {here.map((thread) => (
        <article
          key={thread.id}
          className="space-y-3 rounded-lg border border-stone-200 p-3 text-sm dark:border-stone-800"
        >
          {thread.comments.map((comment) => (
            <div key={comment.id}>
              <div className="text-xs text-stone-600 dark:text-stone-400">
                {comment.author === "you" ? "You" : comment.author},{" "}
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
              <span className="text-stone-600 dark:text-stone-400">
                Resolved
              </span>
              <Button
                onClick={() =>
                  onChange((t) => setResolved(t, thread.id, false))
                }
              >
                Reopen
              </Button>
            </div>
          ) : (
            <>
              <Write
                label="Reply"
                action="Reply"
                onSend={(text) =>
                  onChange((t) => reply(t, thread.id, newComment(text)))
                }
              />
              <Button
                onClick={() => onChange((t) => setResolved(t, thread.id, true))}
              >
                Resolve
              </Button>
            </>
          )}
        </article>
      ))}
      <Write
        label="New comment"
        action="Comment"
        onSend={(text) =>
          onChange((t) =>
            startThread(t, crypto.randomUUID(), target, newComment(text)),
          )
        }
      />
    </section>
  );
}

type WriteProps = {
  label: string;
  action: string;
  onSend: (text: string) => void;
};

function Write({ label, action, onSend }: WriteProps) {
  const [text, setText] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!text.trim()) return;
    onSend(text.trim());
    setText("");
  }
  return (
    <form onSubmit={submit} className="space-y-2">
      <textarea
        aria-label={label}
        placeholder={label}
        rows={2}
        className="block w-full rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm dark:border-stone-700 dark:bg-stone-900"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Button type="submit" disabled={!text.trim()}>
        {action}
      </Button>
    </form>
  );
}

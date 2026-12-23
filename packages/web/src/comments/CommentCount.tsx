/** Shows how many comment threads are still open. Shows nothing for none. */
export function CommentCount({ count }: { count: number }) {
  if (count === 0) return null;
  return (
    <span
      role="img"
      aria-label={count === 1 ? "1 open comment" : `${count} open comments`}
      className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full rounded-bl-none bg-badge px-1.5 text-xs font-semibold text-on-badge"
    >
      {count}
    </span>
  );
}

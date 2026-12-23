import type { NodeType } from "@planner/schema";
import type { ReactNode } from "react";

type NodeKind = { label: string; color: string; icon: ReactNode };

/** The name, colour and icon of each node type. Icons are drawn on a 24px grid. */
export const NODE_KINDS: Record<NodeType, NodeKind> = {
  api: {
    label: "API",
    color: "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300",
    icon: <path d="M8 6 3 12l5 6M16 6l5 6-5 6M14 4l-4 16" />,
  },
  queue: {
    label: "Queue",
    color: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
    icon: <path d="M3 7h4v10H3zM10 7h4v10h-4zM17 7h4v10h-4z" />,
  },
  consumer: {
    label: "Consumer",
    color:
      "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
    icon: <path d="M3 12h11M10 7l5 5-5 5M15 4h6v16h-6" />,
  },
  database: {
    label: "Database",
    color:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
    icon: (
      <path d="M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0" />
    ),
  },
  job: {
    label: "Job",
    color:
      "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
    icon: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 3" />,
  },
  ui: {
    label: "UI",
    color: "bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300",
    icon: <path d="M3 5h18v14H3zM3 9h18M6 7h.01" />,
  },
  external: {
    label: "External",
    color: "bg-cyan-100 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-300",
    icon: <path d="M14 4h6v6M20 4l-9 9M10 5H4v15h15v-6" />,
  },
  other: {
    label: "Other",
    color: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300",
    icon: (
      <path d="m12 3 8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12 4 7.500" />
    ),
  },
};

export function NodeIcon({ type }: { type: NodeType }) {
  const kind = NODE_KINDS[type];
  return (
    <span
      data-node-icon={type}
      className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${kind.color}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-5 fill-none stroke-current stroke-2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {kind.icon}
      </svg>
    </span>
  );
}

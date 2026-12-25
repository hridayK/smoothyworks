import { PRODUCT_NAME } from "@planner/schema";
import { type ReactNode, useState } from "react";
import { useNarrow } from "./narrow.ts";

/** Remembers in this browser whether a panel is open. */
export function usePanel(name: string) {
  const narrow = useNarrow();
  const key = `${PRODUCT_NAME}.panel.${name}`;
  const [open, setOpen] = useState(() => {
    if (narrow) return false;
    try {
      return localStorage.getItem(key) !== "closed";
    } catch {
      return true; // The browser does not allow storage.
    }
  });
  function change(next: boolean) {
    setOpen(next);
    if (narrow) return; // There it opens and closes all the time.
    try {
      localStorage.setItem(key, next ? "open" : "closed");
    } catch {
      // It still works, but is not remembered.
    }
  }
  return [open, change] as const;
}

type SidePanelProps = {
  side: "left" | "right";
  /** What is in it, such as "outline". */
  label: string;
  open: boolean;
  /** The other panel is open, which hides this one on a phone. */
  covered: boolean;
  onChange: (open: boolean) => void;
  children: ReactNode;
};

// canvas.PANEL.1
/** A panel beside the canvas, with a button on its edge that hides it. */
export function SidePanel({
  side,
  label,
  open,
  covered,
  onChange,
  children,
}: SidePanelProps) {
  const name = `${open ? "Hide" : "Show"} ${label}`;
  const pointsLeft = (side === "left") === open;
  return (
    <div
      className={`relative flex shrink-0 phone:absolute phone:inset-y-0 phone:z-20 phone:bg-page ${
        side === "left" ? "phone:left-0" : "phone:right-0"
      } ${covered ? "phone:hidden" : ""}`}
    >
      {/* Only hidden, so a search or a half-written comment is not lost. */}
      <div
        className={open ? "flex phone:max-w-[calc(100vw-2.5rem)]" : "hidden"}
      >
        {children}
      </div>
      <button
        type="button"
        aria-expanded={open}
        aria-label={name}
        title={name}
        className={`absolute top-3 z-10 flex size-8 items-center justify-center rounded-md border border-control bg-surface hover:bg-hover ${
          side === "left"
            ? "left-full ml-3 phone:ml-1"
            : "right-full mr-3 phone:mr-1"
        }`}
        onClick={() => onChange(!open)}
      >
        <svg
          viewBox="0 0 24 24"
          className="size-5 fill-none stroke-current stroke-2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path
            d={
              pointsLeft
                ? "m11 7-5 5 5 5M18 7l-5 5 5 5"
                : "m13 7 5 5-5 5M6 7l5 5-5 5"
            }
          />
        </svg>
      </button>
    </div>
  );
}

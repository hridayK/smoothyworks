import { type ReactNode, useId, useRef } from "react";

// canvas.PHONE.1
/** Keeps what is used less often out of the top bar on a phone. */
export function MoreMenu({ children }: { children: ReactNode }) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label="More"
        title="More"
        className="flex size-9 shrink-0 md:order-last items-center justify-center rounded-md border border-control bg-surface hover:bg-hover"
      >
        <svg viewBox="0 0 24 24" className="size-5" aria-hidden="true">
          <path
            className="fill-none stroke-current stroke-3"
            strokeLinecap="round"
            d="M5 12h.01M12 12h.01M19 12h.01"
          />
        </svg>
      </button>
      {/* The browser closes it on a tap outside it or on Escape. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the buttons in it are what is used */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: a key press on a button is also a click */}
      <div
        ref={menu}
        id={id}
        popover="auto"
        className="fixed inset-auto top-14 right-4 w-56 flex-col gap-1 rounded-md border border-control bg-surface p-2 text-ink shadow-lg open:flex [&>button]:border-transparent [&>button]:py-2.5 [&>button]:text-left"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("button")) {
            menu.current?.hidePopover();
          }
        }}
      >
        {children}
      </div>
    </>
  );
}

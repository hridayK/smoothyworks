import type { GlossaryTerm } from "@planner/schema";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { matcher, type Piece } from "./match.ts";

const Glossary = createContext<(text: string) => Piece[]>((text) => [{ text }]);

export function GlossaryProvider({
  terms,
  children,
}: {
  terms: GlossaryTerm[];
  children: ReactNode;
}) {
  const split = useMemo(() => matcher(terms), [terms]);
  return <Glossary value={split}>{children}</Glossary>;
}

// glossary.VIEW.1
/** Text in which each glossary term can show its meaning. */
export function Explained({ text }: { text: string }) {
  const pieces = useContext(Glossary)(text);
  return pieces.map((piece, index) =>
    piece.term ? (
      // biome-ignore lint/suspicious/noArrayIndexKey: pieces have no other identity
      <Term key={index} text={piece.text} term={piece.term} />
    ) : (
      piece.text
    ),
  );
}

const WIDTH = 288;
const GAP = 6;

function Term({ text, term }: { text: string; term: GlossaryTerm }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);

  const show = () => {
    clearTimeout(leaving.current);
    setAt(button.current?.getBoundingClientRect() ?? null);
  };
  // The short wait lets the pointer move from the word onto its meaning.
  const leave = () => {
    leaving.current = setTimeout(() => {
      if (document.activeElement !== button.current) setAt(null);
    }, 150);
  };
  useEffect(() => () => clearTimeout(leaving.current), []);

  useEffect(() => {
    if (!at) return;
    const hide = () => setAt(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("wheel", hide, { passive: true });
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("wheel", hide);
      window.removeEventListener("resize", hide);
    };
  }, [at]);

  const low = at !== null && at.bottom > window.innerHeight * 0.7;
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-describedby={at ? id : undefined}
        className="nodrag nopan relative z-10 cursor-help text-left underline decoration-accent decoration-dotted decoration-2 underline-offset-4"
        onFocus={show}
        onBlur={() => setAt(null)}
        onMouseEnter={show}
        onMouseLeave={leave}
        onClick={(event) => {
          event.stopPropagation();
          show();
        }}
      >
        {text}
      </button>
      {at &&
        createPortal(
          // biome-ignore lint/a11y/useKeyWithClickEvents: this only keeps clicks from reaching what is behind it
          <div
            id={id}
            role="tooltip"
            className="fixed z-50 rounded-md border border-control bg-surface px-3 py-2 text-sm text-ink shadow-lg"
            style={{
              width: WIDTH,
              left: Math.max(
                GAP,
                Math.min(at.left, window.innerWidth - WIDTH - GAP),
              ),
              ...(low
                ? { bottom: window.innerHeight - at.top + GAP }
                : { top: at.bottom + GAP }),
            }}
            onMouseEnter={() => clearTimeout(leaving.current)}
            onMouseLeave={leave}
            onClick={(event) => event.stopPropagation()}
          >
            <span className="block font-semibold">{term.term}</span>
            <span className="block whitespace-pre-wrap">{term.meaning}</span>
          </div>,
          document.body,
        )}
    </>
  );
}

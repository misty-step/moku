import { useEffect, useRef, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Position } from "./types";

/** Interval: two stones a breath apart. The gap equals the ring's own weight. */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 45 21" aria-hidden>
      <circle cx="10.5" cy="10.5" r="10.5" fill="currentColor" />
      <circle
        cx="34.5"
        cy="10.5"
        r="9"
        stroke="currentColor"
        strokeWidth="3"
        fill="none"
      />
    </svg>
  );
}

export type Mood = "idle" | "thinking" | "asleep" | "pleased" | "rueful";
/** Moku is the mark come to life: the solid stone with eyes, and its ring
 * kept a breath away. The ring circles while Moku reads and rests when it dozes. */
export function Moku({ mood = "idle" }: { mood?: Mood }) {
  return (
    <svg className={"moku " + mood} viewBox="0 0 60 52" aria-hidden>
      <defs>
        <radialGradient id="moku-sheen" cx="34%" cy="24%" r="78%">
          <stop offset="0" stopColor="#5d5e5a" />
          <stop offset=".38" stopColor="#2a2b28" />
          <stop offset="1" stopColor="#141512" />
        </radialGradient>
      </defs>
      <circle className="ring" cx="47" cy="11" r="6.5" />
      <circle className="body" cx="26" cy="29" r="21" fill="url(#moku-sheen)" />
      <g className="eyes" fill="#fffdf3">
        <ellipse cx="18.5" cy="30" rx="2.3" ry="3.6" />
        <ellipse cx="33.5" cy="30" rx="2.3" ry="3.6" />
      </g>
      <path
        className="smile"
        d="M15.4 31.4q3.1-5 6.2 0M30.4 31.4q3.1-5 6.2 0"
      />
      <path className="shut" d="M15.6 30.8h5.8M30.6 30.8h5.8" />
    </svg>
  );
}

export function Icon({
  label,
  icon: Glyph,
  act,
  children,
  disabled = false,
  pressed,
  className = "",
}: {
  label: string;
  icon: LucideIcon;
  act: () => void;
  children?: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
  className?: string;
}) {
  return (
    <button
      className={"icon " + className}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={act}
      disabled={disabled}
    >
      <Glyph />
      {children}
    </button>
  );
}

export function Row({
  icon: Glyph,
  lead,
  label,
  sub,
  note,
  act,
  selected = false,
}: {
  icon?: LucideIcon;
  lead?: ReactNode;
  label: string;
  sub?: string;
  note?: string;
  act: () => void;
  selected?: boolean;
}) {
  return (
    <button className="row" aria-current={selected || undefined} onClick={act}>
      {lead}
      {Glyph && <Glyph />}
      <span>
        {label}
        {sub && <small>{sub}</small>}
      </span>
      {note && <em>{note}</em>}
      {selected ? <Check /> : <ChevronRight />}
    </button>
  );
}

export function Drawer({
  title,
  back,
  close,
  children,
}: {
  title: string;
  back?: () => void;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <article>
        <header>
          {back && <Icon label="Back" icon={ArrowLeft} act={back} />}
          <h2>{title}</h2>
          <Icon label="Close" icon={X} act={close} />
        </header>
        {children}
      </article>
    </dialog>
  );
}

/** A thumbnail of the position as it stands. */
export function Mini({ pos }: { pos: Position }) {
  const n = pos.size;
  const c = 100 / n;
  return (
    <svg className="mini" viewBox="0 0 100 100" aria-hidden>
      <rect width="100" height="100" rx="9" />
      {pos.board.map((stone, i) =>
        stone ? (
          <circle
            key={i}
            className={"m" + stone}
            cx={((i % n) + 0.5) * c}
            cy={(Math.floor(i / n) + 0.5) * c}
            r={c * 0.47}
          />
        ) : null,
      )}
    </svg>
  );
}

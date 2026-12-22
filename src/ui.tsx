import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  X,
  type LucideIcon,
} from "lucide-react";
import { stars } from "./geometry";
import { rankName, shortRank } from "./rank";
import type { Position } from "./types";

/** Little Board: a framed 3×3 goban tile with one stone on the centre point.
 * The halo around the stone is cut out of the grid, so whatever surface sits
 * behind the mark shows through it on every theme, room and sheet. */
export function Mark() {
  const id = "lb" + useId().replace(/[^\w-]/g, "");
  return (
    <svg className="mark" viewBox="0 0 64 64" aria-hidden>
      <mask id={id}>
        <rect width="64" height="64" fill="#fff" />
        <circle cx="32" cy="32" r="12.7" />
      </mask>
      <g fill="none" stroke="currentColor" mask={`url(#${id})`}>
        <rect x="6" y="6" width="52" height="52" rx="10" strokeWidth="3.6" />
        <path
          d="M6 19H58M19 6V58M6 32H58M32 6V58M6 45H58M45 6V58"
          strokeWidth="2.2"
        />
      </g>
      <circle cx="32" cy="32" r="10.5" fill="currentColor" />
    </svg>
  );
}

export function RankBadge({ grade }: { grade: number }) {
  return (
    <abbr
      className="rank-badge"
      title={rankName(grade)}
      aria-label={rankName(grade)}
    >
      {shortRank(grade)}
    </abbr>
  );
}

export type Mood = "idle" | "thinking" | "asleep" | "pleased" | "rueful";

/** Moku's eyes, drawn in black inside the stone's mask so they are cut out. */
function Eyes({ mood }: { mood: Mood }) {
  if (mood === "asleep" || mood === "pleased")
    return (
      <path
        d={
          mood === "pleased"
            ? "M14.2 20.6q2.1-3.4 4.2 0M21.6 20.6q2.1-3.4 4.2 0"
            : "M14.2 20.2h4.2M21.6 20.2h4.2"
        }
        fill="none"
        stroke="#000"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    );
  if (mood === "rueful")
    return (
      <g className="eyes">
        <ellipse cx="15.4" cy="21.1" rx="1.75" ry="1.1" />
        <ellipse cx="22.8" cy="21.1" rx="1.75" ry="1.1" />
      </g>
    );
  return (
    <g className="eyes">
      <circle cx="16.3" cy="19.6" r="1.75" />
      <circle cx="23.7" cy="19.6" r="1.75" />
    </g>
  );
}

/** Moku sits on the centre point of the Little Board; expression lives
 * entirely in two tiny dot eyes. Halo and eyes are knocked out, not painted. */
export function Moku({ mood = "idle" }: { mood?: Mood }) {
  const id = "moku" + useId().replace(/[^\w-]/g, "");
  return (
    <svg className={"moku " + mood} viewBox="0 0 40 40" aria-hidden>
      <mask id={id + "g"}>
        <rect width="40" height="40" fill="#fff" />
        <circle cx="20" cy="20" r="11.5" />
      </mask>
      <mask id={id + "s"}>
        <rect width="40" height="40" fill="#fff" />
        <Eyes mood={mood} />
      </mask>
      <g fill="none" stroke="currentColor" mask={`url(#${id}g)`}>
        <rect x="1.5" y="1.5" width="37" height="37" rx="7" strokeWidth="2.2" />
        <path
          d="M1.5 11H38.5M11 1.5V38.5M1.5 20H38.5M20 1.5V38.5M1.5 29H38.5M29 1.5V38.5"
          strokeWidth="1.3"
        />
      </g>
      <circle
        cx="20"
        cy="20"
        r="10.2"
        fill="currentColor"
        mask={`url(#${id}s)`}
      />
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

/** A small menu beside its button. It closes on Escape or a press elsewhere. */
export function Popup({
  className,
  wrap = "",
  trigger,
  children,
}: {
  className: string;
  wrap?: string;
  trigger: (toggle: () => void) => ReactNode;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", press);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", press);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div className={("popup-wrap " + wrap).trim()} ref={ref}>
      {trigger(() => setOpen(!open))}
      {open && (
        <div className={"popup " + className}>
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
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
  label: ReactNode;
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
  rail = false,
  title,
  back,
  close,
  children,
}: {
  rail?: boolean;
  title: string;
  back?: () => void;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    // Rail sheets leave navigation interactive. Confirmation and account
    // dialogs still own the whole screen.
    if (rail) el.show();
    else el.showModal();
    return () => el.close();
  }, [rail]);
  return (
    <>
      {rail && <div className="shade" aria-hidden onClick={close} />}
      <dialog
        className={rail ? "sheet" : undefined}
        closedby="closerequest"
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
    </>
  );
}

/** A thumbnail of the position as it stands. */
export function Mini({
  pos,
  finish,
  large = false,
}: {
  pos: Position;
  finish?: string;
  large?: boolean;
}) {
  const n = pos.size;
  const c = 100 / n;
  return (
    <svg
      className={"mini" + (large ? " large" : "")}
      data-finish={finish}
      viewBox="0 0 100 100"
      aria-hidden
    >
      <rect width="100" height="100" rx="9" />
      <g
        className="mini-grid"
        stroke="var(--mini-grid, #67472d)"
        opacity=".56"
        strokeWidth={n > 13 ? 0.48 : large ? 0.65 : 0.72}
      >
        {Array.from({ length: n }, (_, i) => (
          <path
            key={i}
            d={`M${c / 2} ${c * (i + 0.5)}h${100 - c} M${c * (i + 0.5)} ${c / 2}v${100 - c}`}
          />
        ))}
      </g>
      {large && (
        <g
          className="mini-stars"
          fill="var(--mini-star, var(--mini-grid, #67472d))"
          opacity=".72"
        >
          {stars(n).map(([x, y]) => (
            <circle
              key={x + "-" + y}
              cx={(x + 0.5) * c}
              cy={(y + 0.5) * c}
              r={n === 19 ? 0.7 : 1.05}
            />
          ))}
        </g>
      )}
      {pos.board.map((stone, i) =>
        stone ? (
          <circle
            key={i}
            className={"m" + stone}
            cx={((i % n) + 0.5) * c}
            cy={(Math.floor(i / n) + 0.5) * c}
            r={c * 0.46}
          />
        ) : null,
      )}
    </svg>
  );
}

import { useEffect, useRef, type ReactNode } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  X,
  type LucideIcon,
} from "lucide-react";
import { rankName, shortRank } from "./rank";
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

/** Miniature Go board frame with aligned top and left coordinate edge ticks
 * and a subtle star point. Matches Lucide's stroke weight at 19×19px in currentColor. */
export function CoordinatesIcon() {
  return (
    <svg
      className="coords-icon"
      width="19"
      height="19"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M8.75 2.5v1.75M12.25 2.5v1.75M15.75 2.5v1.75M2.5 8.75h1.75M2.5 12.25h1.75M2.5 15.75h1.75" />
      <rect x="6.75" y="6.75" width="11" height="11" rx="1.6" />
      <path d="M12.25 6.75v11M6.75 12.25h11" strokeWidth="1.25" opacity="0.72" />
      <circle cx="12.25" cy="12.25" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Calm three-dot Manaburn thinking cadence (static under reduced motion). */
export function ThinkingDots() {
  return (
    <span className="thinking-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

export type Mood = "idle" | "thinking" | "asleep" | "pleased" | "rueful";
/** One stone; expression lives entirely in the eyes. */
export function Moku({ mood = "idle" }: { mood?: Mood }) {
  return (
    <svg className={"moku " + mood} viewBox="0 0 40 40" aria-hidden>
      <circle cx="20" cy="20" r="20" fill="currentColor" />
      {mood === "pleased" || mood === "asleep" ? (
        <path
          d={
            mood === "pleased"
              ? "M10 22q3-6 6 0M24 22q3-6 6 0"
              : "M10 22h6M24 22h6"
          }
          fill="none"
          stroke="var(--layer)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
      ) : (
        <g className="eyes" fill="var(--layer)">
          <rect x="11.5" y="16" width="4.6" height="9.5" rx="2.3" />
          <rect x="23.9" y="16" width="4.6" height="9.5" rx="2.3" />
        </g>
      )}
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
  const stars = n === 9 ? [2, 6] : n === 13 ? [3, 9] : [3, 9, 15];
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
        <g className="mini-stars" fill="var(--mini-star, var(--mini-grid, #67472d))" opacity=".72">
          {stars.flatMap((x) =>
            stars.map((y) => (
              <circle
                key={x + "-" + y}
                cx={(x + 0.5) * c}
                cy={(y + 0.5) * c}
                r={n === 19 ? 0.7 : 1.05}
              />
            )),
          )}
          {n !== 19 && <circle cx={50} cy={50} r={1.05} />}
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

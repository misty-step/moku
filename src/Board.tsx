import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { margin, nearest, point, stars } from "./geometry";
import { play } from "./go";
import { Surface, type Finish, type StoneStyle } from "./materials";
import { breath } from "./sound";
import type { LineStone } from "./teacher";
import type { Cell, Position } from "./types";

/** Why a group stands out while counting: Moku can't call it, or the players
 * have changed Moku's call. */
export type Flag = "unsure" | "disputed";

/** What a thumb covers: the lines and stones around the aimed point, enlarged
 * and lifted clear of the hand. */
function Loupe({
  p,
  at,
  beside,
  playable,
}: {
  p: Position;
  at: number;
  beside: number;
  playable: boolean;
}) {
  const n = p.size;
  const x = at % n;
  const y = Math.floor(at / n);
  const near = p.board.flatMap((cell, i) =>
    cell && Math.abs((i % n) - x) <= 3 && Math.abs(Math.floor(i / n) - y) <= 3
      ? [{ i, cell }]
      : [],
  );
  return (
    <div
      className="loupe"
      data-beside={beside || undefined}
      style={
        {
          "--x": (x / (n - 1)) * 100 + "%",
          "--y": (y / (n - 1)) * 100 + "%",
          "--side": beside,
        } as CSSProperties
      }
      aria-hidden
    >
      <svg viewBox={`${x - 2.7} ${y - 2.7} 5.4 5.4`}>
        {Array.from({ length: n }, (_, i) => (
          <path key={i} d={`M0 ${i}H${n - 1}M${i} 0V${n - 1}`} />
        ))}
        {stars(n).map(([sx, sy]) => (
          <circle key={sx + "-" + sy} className="dot" cx={sx} cy={sy} r=".09" />
        ))}
        {near.map(({ i, cell }) => (
          <circle
            key={i}
            className={"m" + cell}
            cx={i % n}
            cy={Math.floor(i / n)}
            r=".47"
          />
        ))}
        {playable && !p.board[at] && (
          <circle className={"next m" + p.turn} cx={x} cy={y} r=".47" />
        )}
      </svg>
      <b>{point(at, n)}</b>
    </div>
  );
}

export function Board({
  p,
  finish,
  stones = "classic",
  move,
  locked,
  coordinates,
  territory,
  dead,
  flags,
  marking = false,
  hint,
  marks,
  onlyMarks = false,
  line,
  owner,
  focusPoint,
  onHoverPoint,
  atari,
  opponentAtari,
}: {
  atari?: number[]; // player's own stones with one liberty left (Beginner cues)
  opponentAtari?: number[]; // opponent's stones in atari, styled distinctly if shown
  p: Position;
  finish: Finish;
  stones?: StoneStyle;
  move: (i: number) => void;
  locked: boolean;
  coordinates: boolean;
  territory?: Cell[];
  dead?: number[];
  flags?: Map<number, Flag>;
  marking?: boolean;
  hint?: number;
  onlyMarks?: boolean;
  marks?: Map<number, string>; // engine candidates, lettered
  line?: Map<number, LineStone>; // the stepped variation line: order, colour & active step
  owner?: number[]; // engine territory estimate, -9..9, positive Black
  focusPoint?: number | null; // synchronized highlight from Ask Moku explanation or steps
  onHoverPoint?: (i: number | null) => void;
}) {
  const n = p.size;
  const step = 100 / (n - 1);
  const indices = Array.from({ length: n }, (_, i) => i);
  const lines = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<number>();
  // The point under the cursor or finger, and how it is being pointed at.
  const [aim, setAim] = useState<number | null>(null);
  const [thumb, setThumb] = useState<{ tight: boolean; beside: number } | null>(
    null,
  );
  const touch = useRef({
    finger: false,
    down: false,
    lifted: -1e4,
    since: 0,
    from: null as number | null,
    slid: false,
  });
  // On a tight grid a quick tap only marks the point; a second tap plays it.
  const [pending, setPending] = useState<number | null>(null);
  useEffect(() => setPending(null), [p.moves.length, p.size, locked]);
  const entry = Math.min(focus ?? (n * n - 1) / 2, n * n - 1);

  const open = (i: number) =>
    !locked &&
    (marking ? !!p.board[i] : !p.board[i]) &&
    (!onlyMarks || !!marks?.has(i));
  // A finger can slide to correct itself wherever a stone may be placed.
  const slides = !locked && !onlyMarks && !marking;
  /** The point under the finger, or the one waiting for its second tap. */
  const shown = aim ?? pending;
  const legal =
    shown !== null &&
    open(shown) &&
    !marking &&
    (onlyMarks || !!play(p, shown));

  /** The point an event means, free or not. */
  function under(e: PointerEvent | MouseEvent) {
    const r = lines.current!.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    // More than a board margin away means the finger has left to cancel.
    const slack = margin(n) / 60;
    if (x < -slack || y < -slack || x > 1 + slack || y > 1 + slack) return null;
    return nearest(x, y, n);
  }
  function pointAt(i: number | null) {
    if (i === aim) return;
    setAim(i);
    onHoverPoint?.(i);
    if (i !== null && !marking && open(i)) breath();
  }
  function reach(e: PointerEvent) {
    const i = under(e);
    const r = lines.current!.getBoundingClientRect();
    const cell = r.width / (n - 1);
    // Near the top of the screen there is no room above the finger.
    const cramped = e.clientY < 190;
    setThumb({
      tight: cell < 30,
      beside: cramped ? (e.clientX > innerWidth / 2 ? -1 : 1) : 0,
    });
    pointAt(i);
  }
  function lift() {
    touch.current.down = false;
    setThumb(null);
    pointAt(null);
  }
  const place = (i: number | null) => {
    if (i !== null && open(i)) move(i);
  };

  return (
    <div
      className="board"
      data-finish={finish}
      data-stones={stones}
      data-slides={slides || undefined}
      style={
        {
          "--gap": margin(n) + "%",
          "--step": step + "%",
          "--n": n,
        } as CSSProperties
      }
      onPointerDown={(e) => {
        touch.current.finger = e.pointerType === "touch";
        if (!touch.current.finger || !slides || !e.isPrimary) return;
        touch.current.down = true;
        touch.current.since = e.timeStamp;
        touch.current.from = under(e);
        touch.current.slid = false;
        e.currentTarget.setPointerCapture(e.pointerId);
        reach(e);
      }}
      onPointerMove={(e) => {
        if (e.pointerType !== "touch") pointAt(under(e));
        else if (touch.current.down && e.isPrimary) {
          if (under(e) !== touch.current.from) touch.current.slid = true;
          reach(e);
        }
      }}
      onPointerUp={(e) => {
        if (!touch.current.down || !e.isPrimary) return;
        touch.current.lifted = e.timeStamp;
        const i = under(e);
        const tight =
          lines.current!.getBoundingClientRect().width / (n - 1) < 24;
        const quick =
          !touch.current.slid && e.timeStamp - touch.current.since < 400;
        lift();
        // Sliding or resting a finger is already aiming; a quick tap on a
        // tight grid is not, unless it repeats the marked point.
        if (tight && quick && i !== pending && i !== null && open(i)) {
          setPending(i);
          breath();
          return;
        }
        setPending(null);
        place(i);
      }}
      onPointerCancel={lift}
      onPointerLeave={() => {
        if (!touch.current.down) pointAt(null);
      }}
      onClick={(e) => {
        // The lift already played this stone; the click after it is an echo.
        if (e.timeStamp - touch.current.lifted < 700) return;
        const key = (e.target as Element).closest<HTMLElement>(".intersection");
        if (!e.detail && key) place(Number(key.dataset.at));
        else place(under(e));
      }}
    >
      <Surface finish={finish} />
      <div
        className="lines"
        ref={lines}
        role="group"
        aria-label={n + " by " + n + " Go board"}
      >
        <svg viewBox="0 0 1000 1000" aria-hidden>
          {indices.map((i) => (
            <path
              key={i}
              vectorEffect="non-scaling-stroke"
              stroke="currentColor"
              strokeWidth={i === 0 || i === n - 1 ? 1.6 : 1.04}
              d={`M0 ${i * step * 10}h1000 M${i * step * 10} 0v1000`}
            />
          ))}
          {stars(n).map(([x, y]) => (
            <circle
              key={x + "-" + y}
              cx={x * step * 10}
              cy={y * step * 10}
              r={n === 19 ? 5 : 7}
              fill="var(--star, currentColor)"
            />
          ))}
        </svg>
        {coordinates && (
          <div className="coords" aria-hidden>
            {indices.map((i) => (
              <span key={i}>
                <b style={{ left: i * step + "%", top: "var(--offset)" }}>
                  {point(i, n)[0]}
                </b>
                <b style={{ left: i * step + "%", bottom: "var(--offset)" }}>
                  {point(i, n)[0]}
                </b>
                <b style={{ top: i * step + "%", left: "var(--offset)" }}>
                  {n - i}
                </b>
                <b style={{ top: i * step + "%", right: "var(--offset)" }}>
                  {n - i}
                </b>
              </span>
            ))}
          </div>
        )}
        {p.board.map((cell, i) => {
          const x = i % n,
            y = Math.floor(i / n);
          const stepped = line?.get(i);
          const synced = focusPoint === i;
          const removed = dead?.includes(i);
          const flag = flags?.get(i);
          const ownThreat = !!cell && !!atari?.includes(i);
          const oppThreat = !ownThreat && !!cell && !!opponentAtari?.includes(i);
          return (
            <button
              key={i}
              data-at={i}
              className={"intersection" + (synced ? " synced" : "")}
              style={{ left: x * step + "%", top: y * step + "%" }}
              tabIndex={entry === i ? 0 : -1}
              aria-label={
                point(i, n) +
                (cell === 1 ? ", Black" : cell === 2 ? ", White" : "") +
                (removed ? ", marked dead" : "") +
                (ownThreat
                  ? ", your stone in atari"
                  : oppThreat
                    ? ", opponent stone in atari"
                    : "") +
                (flag === "unsure"
                  ? ", unsettled"
                  : flag
                    ? ", changed from Moku’s count"
                    : "") +
                (marking && cell ? ", toggle group" : "") +
                (territory?.[i]
                  ? territory[i] === 1
                    ? ", Black territory"
                    : ", White territory"
                  : "") +
                (stepped
                  ? `, variation move ${stepped.num} (${stepped.color === 1 ? "Black" : "White"})`
                  : "") +
                (marks?.has(i)
                  ? (onlyMarks ? ", option " : ", Moku’s choice ") +
                    marks.get(i)
                  : "")
              }
              aria-disabled={!open(i)}
              onFocus={(e) => {
                setFocus(i);
                if (e.currentTarget.matches(":focus-visible")) setAim(i);
                onHoverPoint?.(i);
              }}
              onBlur={() => {
                setAim(null);
                onHoverPoint?.(null);
              }}
              onKeyDown={(e) => {
                let to = i;
                if (e.key === "ArrowRight" && x < n - 1) to++;
                if (e.key === "ArrowLeft" && x > 0) to--;
                if (e.key === "ArrowDown" && y < n - 1) to += n;
                if (e.key === "ArrowUp" && y > 0) to -= n;
                if (to !== i) {
                  e.preventDefault();
                  e.currentTarget
                    .parentElement!.querySelectorAll("button")
                    [to].focus();
                }
              }}
            >
              {removed ? (
                <>
                  <span className={"stone removed c" + cell} />
                  {!!territory?.[i] && (
                    <span className={"land c" + territory[i]} />
                  )}
                  <span className="cross" aria-hidden />
                </>
              ) : stepped ? (
                <span
                  className={
                    "stone read c" +
                    stepped.color +
                    (stepped.current ? " current" : "")
                  }
                >
                  {stepped.num}
                </span>
              ) : cell ? (
                <span
                  className={
                    "stone c" +
                    cell +
                    (p.moves.at(-1) === i ? " last" : "") +
                    (ownThreat
                      ? " atari atari-own"
                      : oppThreat
                        ? " atari-opponent"
                        : "")
                  }
                />
              ) : territory?.[i] ? (
                <span className={"land c" + territory[i]} />
              ) : (
                shown === i &&
                legal &&
                !marks?.has(i) && <span className={"stone ghost c" + p.turn} />
              )}
              {flag && (
                <span className={"flag c" + cell + " " + flag} aria-hidden>
                  {flag === "unsure" && "?"}
                </span>
              )}
              {owner &&
                !territory &&
                Math.abs(owner[i]) > 2 &&
                (!cell || (cell === 1) !== owner[i] > 0) && (
                  <span
                    className={"land est c" + (owner[i] > 0 ? 1 : 2)}
                    style={{ opacity: Math.abs(owner[i]) / 9 }}
                  />
                )}
              {marks?.has(i) && !cell && !stepped && (
                <span className="mark-point">{marks.get(i)}</span>
              )}
              {hint === i && <span className="hint" />}
              {synced && <span className="sync-ring" aria-hidden />}
            </button>
          );
        })}
        {!thumb && pending !== null && (
          <>
            <i
              className="crosshair"
              style={
                {
                  "--x": (pending % n) * step + "%",
                  "--y": Math.floor(pending / n) * step + "%",
                } as CSSProperties
              }
              aria-hidden
            />
            <b
              className="tap-again"
              data-low={pending < (n * n) / 2 || undefined}
              role="status"
            >
              Tap {point(pending, n)} again to play
            </b>
          </>
        )}
        {thumb && aim !== null && (
          <>
            <i
              className="crosshair"
              style={
                {
                  "--x": (aim % n) * step + "%",
                  "--y": Math.floor(aim / n) * step + "%",
                } as CSSProperties
              }
              aria-hidden
            />
            {thumb.tight && (
              <Loupe p={p} at={aim} beside={thumb.beside} playable={legal} />
            )}
          </>
        )}
      </div>
    </div>
  );
}

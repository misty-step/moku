import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { breath } from "./sound";
import { point } from "./teacher";
import type { Position, Cell } from "./types";

export const finishes = [
  "Kaya",
  "Hinoki",
  "Walnut",
  "Archival Paper",
  "Celadon",
  "Basalt",
  "Indigo",
  "Manaburn",
] as const;
export type Finish = (typeof finishes)[number];

export const stoneStyles = [
  { id: "classic", name: "Classic", sub: "Slate & Clamshell" },
  { id: "matte", name: "Matte", sub: "Obsidian & Alabaster" },
  { id: "manaburn", name: "Manaburn", sub: "Vermilion Accent" },
] as const;
export type StoneStyle = (typeof stoneStyles)[number]["id"];

export interface LineStone {
  num: number;
  color: Cell;
  current?: boolean;
}

// How each surface is made: long wood fibres, dyed cloth, pooled glaze,
// architectural halftone cotton-paper, or plain mineral fleck.
const make: Record<
  Finish,
  ["wood" | "weave" | "glaze" | "fleck" | "halftone", number]
> = {
  Kaya: ["wood", 1],
  Hinoki: ["wood", 0.72],
  Walnut: ["wood", 0.95],
  Indigo: ["weave", 1],
  Celadon: ["glaze", 1],
  Basalt: ["fleck", 1],
  "Archival Paper": ["fleck", 1],
  Manaburn: ["halftone", 1],
};

// Cut long, gently wandering fibres from a common grain. Cache the tile once per finish.
const tiles = new Map<Finish, HTMLCanvasElement>();
function grain(finish: Finish) {
  const cached = tiles.get(finish);
  if (cached) return cached;
  const tile = document.createElement("canvas"),
    n = 1024;
  tile.width = tile.height = n;
  const ctx = tile.getContext("2d")!;
  const bitmap = ctx.createImageData(n, n);
  let seed = 2179;
  const noise = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296 - 0.5;
  const ribbon = Array.from({ length: n + 128 }, () => noise());
  const [kind, depth] = make[finish];
  const wood = kind === "wood";
  for (let y = 0; y < n; y++) {
    const shift = 2 * Math.sin(y * 0.006) + 0.8 * Math.sin(y * 0.018);
    for (let x = 0; x < n; x++) {
      const u =
        x +
        50 +
        shift * (0.65 + 0.55 * Math.sin(x * 0.014)) +
        6 * Math.sin(x * 0.023 + y * 0.004);
      const ix = Math.floor(u);
      const fiber = ribbon[ix] * (ix + 1 - u) + ribbon[ix + 1] * (u - ix);
      const ring = Math.sin(u * 0.32 + 2 * Math.cos(u * 0.09));
      const fleck = noise();
      let pigment = fleck;
      if (wood)
        pigment =
          (fiber * 0.61 +
            ring * 0.18 +
            Math.sin(u * 0.067) * 0.12 +
            fleck * 0.55) *
          depth;
      else if (kind === "weave")
        pigment =
          Math.sin((x * Math.PI) / 3) * Math.sin((y * Math.PI) / 3) * 0.75 +
          fleck * 0.5;
      else if (kind === "glaze")
        pigment =
          fleck * 0.35 +
          0.5 *
            Math.sin(x * 0.011 + 3 * Math.sin(y * 0.004)) *
            Math.sin(y * 0.013 + 2 * Math.sin(x * 0.005));
      else if (kind === "halftone") {
        // Subtle archival paper grain with whisper-quiet editorial screen cadence.
        const dot =
          ((x + (y & 4)) % 8 === 0 && y % 8 === 0 ? -0.45 : 0) +
          Math.sin(x * 0.015) * Math.sin(y * 0.015) * 0.14;
        pigment = fleck * 0.36 + dot;
      }
      const k = (y * n + x) * 4;
      bitmap.data[k] = pigment > 0 ? 255 : 51;
      bitmap.data[k + 1] = pigment > 0 ? 246 : 30;
      bitmap.data[k + 2] = pigment > 0 ? 206 : 13;
      bitmap.data[k + 3] =
        Math.abs(pigment) * (wood ? 52 : kind === "halftone" ? 28 : 34);
    }
  }
  ctx.putImageData(bitmap, 0, 0);
  tiles.set(finish, tile);
  return tile;
}
export function Surface({ finish }: { finish: Finish }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const swatch = canvas.clientWidth < 120;
    const n = swatch ? 120 : 1024;
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(grain(finish), 0, 0, n, n);
    // Give the Manaburn board swatch its unmistakable editorial hairline + vermilion hoshi mark.
    if (swatch && finish === "Manaburn") {
      ctx.strokeStyle = "rgba(36, 34, 29, 0.34)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, n / 2);
      ctx.lineTo(n, n / 2);
      ctx.moveTo(n / 2, 0);
      ctx.lineTo(n / 2, n);
      ctx.stroke();
      ctx.fillStyle = "#d23f1e";
      ctx.beginPath();
      ctx.arc(n / 2, n / 2, 7.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [finish]);
  return <canvas aria-hidden ref={ref} data-finish={finish} />;
}

/** Tactile paired Black + White stone preview swatch for Settings and the dock. */
export function StoneSwatch({ styleId }: { styleId: StoneStyle }) {
  return (
    <span className="stone-chip" data-stones={styleId} aria-hidden>
      <span className="stone c1 last" />
      <span className="stone c2" />
    </span>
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
  marking,
  hint,
  marks,
  onlyMarks = false,
  line,
  owner,
  focusPoint,
  onHoverPoint,
}: {
  p: Position;
  finish: Finish;
  stones?: StoneStyle;
  move: (i: number) => void;
  locked: boolean;
  coordinates: boolean;
  territory?: Cell[];
  dead?: number[];
  marking?: boolean;
  hint?: number;
  onlyMarks?: boolean;
  marks?: Map<number, string>; // engine candidates, lettered
  line?: Map<number, LineStone>; // the stepped variation line: order, colour & active step
  owner?: number[]; // engine territory estimate, -9..9, positive Black
  focusPoint?: number | null; // synchronized highlight from Ask Moku explanation or steps
  onHoverPoint?: (i: number | null) => void;
}) {
  const [focus, setFocus] = useState(40);
  const n = p.size;
  const indices = Array.from({ length: n }, (_, i) => i);
  const gap = n === 19 ? 6 : n === 13 ? 7 : 9;
  const d = 100 / (n - 1);
  const stars = n === 9 ? [2, 6] : n === 13 ? [3, 9] : [3, 9, 15];
  return (
    <div
      className="board"
      data-finish={finish}
      data-stones={stones}
      style={
        { "--gap": gap + "%", "--step": d + "%", "--n": n } as CSSProperties
      }
      onPointerLeave={() => onHoverPoint?.(null)}
    >
      <Surface finish={finish} />
      <div
        className="lines"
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
              d={`M0 ${i * d * 10}h1000 M${i * d * 10} 0v1000`}
            />
          ))}
          {stars.flatMap((x) =>
            stars.map((y) => (
              <circle
                key={x + "-" + y}
                cx={x * d * 10}
                cy={y * d * 10}
                r={n === 19 ? 5 : 7}
                fill="var(--star, currentColor)"
              />
            )),
          )}
          {n !== 19 && (
            <circle cx="500" cy="500" r="7" fill="var(--star, currentColor)" />
          )}
        </svg>
        {coordinates && (
          <div className="coords" aria-hidden>
            {indices.map((i) => (
              <span key={i}>
                <b style={{ left: i * d + "%", top: "var(--offset)" }}>
                  {point(i, n)[0]}
                </b>
                <b style={{ left: i * d + "%", bottom: "var(--offset)" }}>
                  {point(i, n)[0]}
                </b>
                <b style={{ top: i * d + "%", left: "var(--offset)" }}>
                  {n - i}
                </b>
                <b style={{ top: i * d + "%", right: "var(--offset)" }}>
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
          const blocked =
            locked ||
            (marking ? !cell : !!cell) ||
            (onlyMarks && !marks?.has(i));
          return (
            <button
              key={i}
              className={"intersection" + (synced ? " synced" : "")}
              data-next={!blocked && !cell ? p.turn : 0}
              style={{ left: x * d + "%", top: y * d + "%" }}
              tabIndex={Math.min(focus, n * n - 1) === i ? 0 : -1}
              aria-label={
                point(i, n) +
                (cell === 1 ? ", Black" : cell === 2 ? ", White" : "") +
                (removed ? ", marked dead" : "") +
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
              aria-disabled={blocked}
              onClick={() => {
                if (!blocked) move(i);
              }}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") {
                  if (!cell && !blocked) breath();
                  onHoverPoint?.(i);
                }
              }}
              onFocus={() => {
                setFocus(i);
                onHoverPoint?.(i);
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
                    "stone c" + cell + (p.moves.at(-1) === i ? " last" : "")
                  }
                />
              ) : territory?.[i] ? (
                <span className={"land c" + territory[i]} />
              ) : (
                !blocked &&
                !marks?.has(i) && <span className={"stone ghost c" + p.turn} />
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
      </div>
    </div>
  );
}

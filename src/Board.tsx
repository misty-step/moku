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
] as const;
export type Finish = (typeof finishes)[number];
// How each surface is made: long wood fibres, dyed
// cloth, pooled glaze, or plain mineral fleck.
const make: Record<Finish, ["wood" | "weave" | "glaze" | "fleck", number]> = {
  Kaya: ["wood", 1],
  Hinoki: ["wood", 0.72],
  Walnut: ["wood", 0.95],
  Indigo: ["weave", 1],
  Celadon: ["glaze", 1],
  Basalt: ["fleck", 1],
  "Archival Paper": ["fleck", 1],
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
      if (kind === "weave")
        pigment =
          Math.sin((x * Math.PI) / 3) * Math.sin((y * Math.PI) / 3) * 0.75 +
          fleck * 0.5;
      else if (kind === "glaze")
        pigment =
          fleck * 0.35 +
          0.5 *
            Math.sin(x * 0.011 + 3 * Math.sin(y * 0.004)) *
            Math.sin(y * 0.013 + 2 * Math.sin(x * 0.005));
      const k = (y * n + x) * 4;
      bitmap.data[k] = pigment > 0 ? 255 : 51;
      bitmap.data[k + 1] = pigment > 0 ? 246 : 30;
      bitmap.data[k + 2] = pigment > 0 ? 206 : 13;
      bitmap.data[k + 3] = Math.abs(pigment) * (wood ? 52 : 34);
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
    const n = canvas.clientWidth < 120 ? 120 : 1024;
    canvas.width = canvas.height = n;
    canvas.getContext("2d")!.drawImage(grain(finish), 0, 0, n, n);
  }, [finish]);
  return <canvas aria-hidden ref={ref} data-finish={finish} />;
}

export function Board({
  p,
  finish,
  move,
  locked,
  coordinates,
  territory,
  hint,
  marks,
  line,
  owner,
}: {
  p: Position;
  finish: Finish;
  move: (i: number) => void;
  locked: boolean;
  coordinates: boolean;
  territory?: Cell[];
  hint?: number;
  marks?: Map<number, string>; // engine candidates, lettered
  line?: Map<number, [number, Cell]>; // the selected line: order and colour
  owner?: number[]; // engine territory estimate, -9..9, positive Black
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
      style={
        { "--gap": gap + "%", "--step": d + "%", "--n": n } as CSSProperties
      }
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
                fill="currentColor"
              />
            )),
          )}
          {n !== 19 && <circle cx="500" cy="500" r="7" fill="currentColor" />}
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
          return (
            <button
              key={i}
              className="intersection"
              data-next={!locked && !cell ? p.turn : 0}
              style={{ left: x * d + "%", top: y * d + "%" }}
              tabIndex={Math.min(focus, n * n - 1) === i ? 0 : -1}
              aria-label={
                point(i, n) +
                (cell === 1 ? ", Black" : cell === 2 ? ", White" : "") +
                (marks?.has(i) ? ", Moku’s choice " + marks.get(i) : "")
              }
              aria-disabled={!!cell || locked}
              onClick={() => {
                if (!locked && !cell) move(i);
              }}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse" && !cell && !locked) breath();
              }}
              onFocus={() => setFocus(i)}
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
              {cell ? (
                <span
                  className={
                    "stone c" + cell + (p.moves.at(-1) === i ? " last" : "")
                  }
                />
              ) : territory?.[i] ? (
                <span className={"land c" + territory[i]} />
              ) : line?.has(i) ? (
                <span className={"stone read c" + line.get(i)![1]}>
                  {line.get(i)![0]}
                </span>
              ) : (
                !locked &&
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
              {marks?.has(i) && !cell && (
                <span className="mark-point">{marks.get(i)}</span>
              )}
              {hint === i && <span className="hint" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

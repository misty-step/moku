// The one description of the grid: names of points, the marked stars, how far
// the lines sit from the wood's edge, and which point a finger or cursor means.
import type { Size } from "./types";

const letters = "ABCDEFGHJKLMNOPQRST";

/** "D4" for a board index; "Pass" for −1. */
export const point = (i: number, size: number) =>
  i < 0 ? "Pass" : letters[i % size] + (size - Math.floor(i / size));

/** The index behind a coordinate like "D4", or null when it is off the board. */
export function pointIndex(coord: string, size: number): number | null {
  const m = /^([A-HJ-T])(1[0-9]|[1-9])$/.exec(coord.toUpperCase());
  if (!m) return null;
  const x = letters.indexOf(m[1]);
  const row = Number(m[2]);
  if (x >= size || row > size) return null;
  return (size - row) * size + x;
}

/** Star points as [column, row]. */
export function stars(size: Size): [number, number][] {
  const lines = size === 9 ? [2, 6] : size === 13 ? [3, 9] : [3, 9, 15];
  const points = lines.flatMap((x) =>
    lines.map((y): [number, number] => [x, y]),
  );
  const middle = (size - 1) / 2;
  return size === 19 ? points : [...points, [middle, middle]];
}

/** Wood outside the first line, as a percentage of the board. */
export const margin = (size: Size) => (size === 19 ? 6 : size === 13 ? 7 : 9);

/** The point meant by a position on the grid, where (0, 0) is the top left
 * intersection and (1, 1) the bottom right. The wood outside the lines
 * belongs to the nearest edge point, so corners are as easy to hit as the
 * centre. With `wants`, a near miss settles on the closest point that fits,
 * up to one line away. */
export function nearest(
  x: number,
  y: number,
  size: Size,
  wants?: (i: number) => boolean,
): number {
  const last = size - 1;
  const clamp = (v: number) => Math.max(0, Math.min(last, v));
  const gx = clamp(x * last);
  const gy = clamp(y * last);
  const cx = Math.round(gx);
  const cy = Math.round(gy);
  const direct = cy * size + cx;
  if (!wants || wants(direct)) return direct;
  let best = direct;
  let reach = 1;
  for (let row = clamp(cy - 1); row <= clamp(cy + 1); row++)
    for (let col = clamp(cx - 1); col <= clamp(cx + 1); col++) {
      const away = Math.hypot(col - gx, row - gy);
      if (away < reach && wants(row * size + col)) {
        reach = away;
        best = row * size + col;
      }
    }
  return best;
}

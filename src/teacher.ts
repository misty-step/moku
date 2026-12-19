// Moku the teacher, as the browser knows it: ask the engine for a move or a
// reading, and ask the coach what it makes of a move.
import { api } from "./online";
import type { Cell, Position, Read, Verdict } from "./types";

export type Voice = "silent" | "key" | "coach";
export const voices: { id: Voice; name: string; about: string }[] = [
  { id: "silent", name: "Silent", about: "Moku plays without comment." },
  {
    id: "key",
    name: "Key moments",
    about: "Moku speaks only when a move changes the game.",
  },
  {
    id: "coach",
    name: "Coach",
    about: "Moku points out a better move whenever one was worth learning.",
  },
];

const letters = "ABCDEFGHJKLMNOPQRST";
export const point = (i: number, size: number) =>
  i === -1 ? "Pass" : letters[i % size] + (size - Math.floor(i / size));

const position = (p: Position) => ({ size: p.size, moves: p.moves });

/** Start the engine early so the first move doesn't wait for it. */
export function wake() {
  return api<{ ready: boolean }>("/moku/wake", { method: "POST" }).catch(
    () => ({ ready: false }),
  );
}

/** Moku's reply at this grade, with its verdict on the move that came before. */
export function reply(p: Position, grade: number) {
  return api<{ move: number; you?: Verdict }>("/moku/move", {
    data: { ...position(p), grade },
    timeout: 75_000,
  });
}

/** Ask Moku: the engine's candidates, lines and territory for this position. */
export function ask(p: Position, next?: number) {
  return api<Read>("/moku/ask", {
    data: { ...position(p), next },
    timeout: 75_000,
  });
}

/** What Moku has to say about a move, if anything. `p` is the position the
 * move was played in. Null when Moku stays quiet or has no voice here. */
export function gloss(p: Position, played: number, voice: Voice, game: string) {
  return api<{ text: string | null }>("/moku/explain", {
    data: { ...position(p), played, voice, game },
    timeout: 60_000,
  }).then(
    (r) => r.text,
    () => null,
  );
}

/** A move the record keeps as a moment: it cost two points or 6% of the win
 * chance by the engine's count. */
export const worthNoting = (v: Verdict) => v.loss >= 2 || v.drop >= 0.06;
export const about = (n: number) =>
  n < 1.5 ? "about a point" : "about " + Math.round(n) + " points";

/** What a reading draws on the board: a letter on each candidate and the chosen
 * line as numbered stones. The chosen line is never hidden: where it passes
 * through another candidate's point, the number stays and that letter goes. */
export function overlay(read: Read, pick: number, p: Position) {
  const chosen = read.lines[pick] ?? read.lines[0];
  const path = new Map<number, [number, Cell]>();
  chosen?.pv.forEach((m, i) => {
    if (i && m >= 0 && m !== chosen.move && !p.board[m] && !path.has(m))
      path.set(m, [i + 1, i % 2 ? ((3 - p.turn) as Cell) : p.turn]);
  });
  const marks = new Map<number, string>();
  read.lines.forEach((l, i) => {
    if (l.move >= 0 && !path.has(l.move)) marks.set(l.move, "ABC"[i]);
  });
  return { marks, path };
}

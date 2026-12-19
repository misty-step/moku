// Moku the teacher, as the browser knows it: ask the engine for a move or a
// reading, and decide whether a verdict is worth a sentence.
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

/** An optional plain-language gloss on a verdict. Null when no translator is set up. */
export function gloss(
  p: Position,
  v: Pick<Verdict, "played" | "best" | "loss" | "drop">,
) {
  return api<{ text: string | null }>("/moku/explain", {
    data: {
      ...position(p),
      played: v.played,
      best: v.best.move,
      pv: v.best.pv,
      loss: v.loss,
      drop: v.drop,
    },
    timeout: 15_000,
  }).then(
    (r) => r.text,
    () => null,
  );
}

export const worthNoting = (v: Verdict) => v.loss >= 2 || v.drop >= 0.06;
const turning = (v: Verdict) => v.loss >= 6 || v.drop >= 0.18;
export const about = (n: number) =>
  n < 1.5 ? "about a point" : "about " + Math.round(n) + " points";
const percent = (n: number) => Math.round(n * 100) + "%";

/** What Moku says about your move, or null when there is nothing to teach.
 * Every sentence states the engine's own numbers for this exact move. */
export function remark(v: Verdict, voice: Voice, size: number, mover: 1 | 2) {
  if (voice === "silent") return null;
  const played = point(v.played, size);
  const best = point(v.best.move, size);
  // The only move that worked, and you found it.
  if (!v.loss && v.gap >= (voice === "coach" ? 5 : 9))
    return `Well found. ${played} was the one move that held; the next best gave up ${about(v.gap)}.`;
  if (!(voice === "coach" ? worthNoting(v) : turning(v))) return null;
  if (v.loss < 6 && v.drop >= 0.18) {
    const mine = (w: number) => percent(mover === 1 ? w : 1 - w);
    return `${played} let the game slip: your chances fell from ${mine(v.best.winrate)} to ${mine(v.winrate)}. ${best} kept them.`;
  }
  if (v.played === -1)
    return `Passing gave up ${about(v.loss)}. ${best} was still worth playing.`;
  if (v.loss >= 15)
    return `${played} was costly, ${about(v.loss)}. ${best} was the move.`;
  if (v.loss >= 6)
    return `${played} gave up ${about(v.loss)}. I’d have played ${best}.`;
  return `${best} was ${about(v.loss)} bigger than ${played}.`;
}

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

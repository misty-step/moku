import type { Cell, Game, Position, Size } from "./types";
import { initial, play, group, score } from "./go";
import { standing, type Checkpoint } from "./rank";

export const color = (c: number) => (c === 1 ? "Black" : "White");
export const finished = (g: Game) =>
  Boolean(
    g.resigned || g.online?.timeout || (g.pos.passes === 2 && !g.scoring),
  );
/** A score as a player reads it: 9½, not 9.5. */
export const points = (n: number) =>
  n % 1 ? (Math.floor(n) || "") + "½" : String(n);
export function result(g: Game) {
  const loss = g.resigned || g.online?.timeout;
  if (loss)
    return color(3 - loss) + " wins · " + (g.resigned ? "resignation" : "time");
  const s = score(g.pos, g.dead);
  return (
    color(s.black > s.white ? 1 : 2) +
    " wins by " +
    points(Math.abs(s.black - s.white))
  );
}
export function fresh(mode: "local" | "solo", size: Size): Game {
  return {
    id: crypto.randomUUID(),
    mode,
    pos: initial(size),
    started: Date.now(),
    updated: Date.now(),
  };
}
export const gameName = (g: Game) =>
  ({
    solo: "Moku",
    local: "Pass & Play",
    live: "Live",
    correspondence: "Correspondence",
  })[g.mode];
/** Only real games with Moku count toward rank: finished, and long enough to
 * mean something (two board widths of moves). */
export const counted = (g: Game) =>
  g.mode === "solo" && finished(g) && g.pos.moves.length >= g.pos.size * 2;
/** You play Black against Moku. */
export function won(g: Game) {
  if (g.resigned) return g.resigned === 2;
  const s = score(g.pos, g.dead);
  return s.black > s.white;
}
/** Your standing, folded from your finished games, oldest first. */
export function progress(games: Game[], seed?: Checkpoint | null) {
  const ranked = games.filter(counted).sort((a, b) => a.updated - b.updated);
  const recent = seed ? ranked.filter((g) => g.updated > seed.updated) : ranked;
  return {
    ...standing(recent.map(won), seed?.grade),
    games: ranked.length,
    wins: ranked.filter(won).length,
  };
}

export type Puzzle = {
  name: string;
  task: string;
  lesson: string;
  start: Position;
  targets: number[];
};
function setup(rows: string[]) {
  const p = initial(9);
  p.board = rows
    .join("")
    .padEnd(81, ".")
    .split("")
    .map((s) => (s === "o" ? 2 : s === "x" ? 1 : 0)) as Cell[];
  p.hashes = [p.board.join("")];
  return p;
}
export const starters: Puzzle[] = [
  {
    name: "One last liberty",
    task: "Capture the white stone.",
    lesson: "Surround a stone on all four sides to capture it.",
    start: setup([
      ".........",
      ".........",
      ".........",
      "....x....",
      "...xox...",
    ]),
    targets: [49],
  },
  {
    name: "Along the edge",
    task: "Capture both white stones.",
    lesson: "The edge closes one side for you.",
    start: setup(["..xoo....", "...xx...."]),
    targets: [5],
  },
  {
    name: "Two eyes",
    task: "Make two separate eyes to live.",
    lesson: "White cannot take both eyes in one move.",
    start: setup(["x...xo...", "xxxxxo...", "oooooo..."]),
    targets: [2],
  },
  {
    name: "Cut off escape",
    task: "Capture the three white stones.",
    lesson: "Connected stones share all their liberties.",
    start: setup([
      ".........",
      "...xx....",
      "..xoox...",
      "...ox....",
      "...x.....",
    ]),
    targets: [29],
  },
];
// Derive the exercise from an actual position, accepting every best immediate capture.
export function fromGame(g: Game): Puzzle | null {
  const { size, moves } = g.pos;
  let start = initial(size);
  let exercise: Puzzle | null = null;
  for (const [i, move] of moves.entries()) {
    if (
      i > 1 &&
      (g.mode !== "solo" || start.turn === 1) &&
      (!g.online || start.turn === g.online.me)
    ) {
      const seen = new Set<number>(),
        takes = new Map<number, number>();
      start.board.forEach((stone, j) => {
        if (!stone || stone === start.turn || seen.has(j)) return;
        const chain = group(start, j);
        chain.stones.forEach((k) => seen.add(k));
        if (chain.liberties.length === 1) {
          const k = chain.liberties[0];
          takes.set(k, (takes.get(k) ?? 0) + chain.stones.length);
        }
      });
      const legal = [...takes].filter(([k]) => play(start, k));
      const best = Math.max(0, ...legal.map(([, n]) => n));
      if (best) {
        const targets = legal.filter(([, n]) => n === best).map(([k]) => k);
        exercise = {
          start,
          targets,
          name: gameName(g) + " · Move " + (i + 1),
          task: "Capture " + best + " stone" + (best > 1 ? "s" : "") + ".",
          lesson: "Look for groups with one empty point left.",
        };
        if (!targets.includes(move)) return exercise;
      }
    }
    start = play(start, move)!;
  }
  return exercise;
}

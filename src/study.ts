import type { Cell, Game, Position, Size } from "./types";
import { initial, play, group, neighbors, score } from "./go";

export const color = (c: number) => (c === 1 ? "Black" : "White");
export const finished = (g: Game) =>
  Boolean(g.resigned || g.online?.timeout || g.pos.passes === 2);
export function result(g: Game) {
  const loss = g.resigned || g.online?.timeout;
  if (loss)
    return color(3 - loss) + " wins · " + (g.resigned ? "resignation" : "time");
  const s = score(g.pos);
  return (
    color(s.black > s.white ? 1 : 2) + " wins by " + Math.abs(s.black - s.white)
  );
}
export function fresh(mode: "local" | "solo", size: Size): Game {
  return {
    id: crypto.randomUUID(),
    mode,
    pos: initial(size),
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
export function strength(games: Game[]) {
  // A local practice rank; short games and concessions without play aren't evidence.
  const counted = games
    .filter(
      (g) =>
        g.mode === "solo" &&
        finished(g) &&
        g.pos.moves.length >= g.pos.size * 2,
    )
    .sort((a, b) => a.updated - b.updated);
  let grade = 25;
  for (const g of counted) {
    const s = score(g.pos);
    grade = Math.min(
      30,
      Math.max(1, grade + (g.resigned || s.black < s.white ? 1 : -2)),
    );
  }
  return {
    rank: counted.length ? grade + " kyu" : "Unranked",
    count: counted.length,
    level: Math.max(0.15, Math.min(0.99, 0.52 + (25 - grade) * 0.065)),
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

export function teaching(p: Position) {
  const i = p.moves.at(-1);
  if (i === undefined) return "You’re Black. Play anywhere to begin.";
  if (i === -1) return "I pass. Pass to count the board.";
  const before = p.hashes.at(-2);
  if (before && p.board.some((c, j) => !c && before[j] === "1"))
    return "I took your last liberty and captured your stones.";
  if (
    neighbors(p.size, i).some(
      (n) => p.board[n] === 1 && group(p, n).liberties.length === 1,
    )
  )
    return "One liberty left. Can you save your stones?";
  if (p.moves.length === 2)
    return "I took a corner. The edges help surround space.";
  if (p.moves.length === 4)
    return "Try connecting your stones to share liberties.";
  if (group(p, i).liberties.length === 1)
    return "Can you see where to capture my stones?";
  return "Your move. The ring marks my last stone.";
}

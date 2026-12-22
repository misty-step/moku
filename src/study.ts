import type { Cell, Game, Position, Size } from "./types";
import { initial, play, group, score, type Rules } from "./go";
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
export function fresh(
  mode: "local" | "solo",
  size: Size,
  rules: Rules & { side?: 1 | 2 } = {},
): Game {
  return {
    id: crypto.randomUUID(),
    mode,
    pos: initial(size, rules),
    ...(mode === "solo" && rules.side === 2 ? { side: 2 as const } : {}),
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
export const sizeLabel = (n: number) => n + " × " + n;
/** A friend game waiting for this player's move. */
export const yours = (g: Game) =>
  !!g.online?.joined && g.pos.turn === g.online.me && !finished(g);
/** What is left on the clock of a friend game. */
export function timeLeft(g: Game) {
  if (!g.online?.deadline) return "";
  const seconds = Math.max(
    0,
    Math.ceil((g.online.deadline - Date.now()) / 1000),
  );
  return seconds >= 86400 && seconds % 86400 === 0
    ? seconds / 86400 + " days left"
    : seconds > 3600
      ? Math.ceil(seconds / 3600) + " hours left"
      : Math.floor(seconds / 60) +
        ":" +
        String(seconds % 60).padStart(2, "0") +
        " left";
}
/** An even game: no handicap and the usual komi. */
export const even = (g: Game) => !g.pos.handicap && g.pos.komi === undefined;
/** Only real games with Moku count toward rank: even, finished, and long
 * enough to mean something (two board widths of moves). */
export const counted = (g: Game) =>
  g.mode === "solo" &&
  even(g) &&
  finished(g) &&
  g.pos.moves.length >= g.pos.size * 2;
/** Whether the player beat Moku. */
export function won(g: Game) {
  const me = g.side ?? 1;
  if (g.resigned) return g.resigned !== me;
  const s = score(g.pos, g.dead);
  return s.black > s.white === (me === 1);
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
  id: string;
  start: Position;
  targets: number[];
  /** Its place in the whole bank, easiest first. */
  number?: number;
  /** Named exercises: from Learn or the player's own games. */
  name?: string;
  task?: string;
  lesson?: string;
  /** What KataGo proved about a puzzle from the bank, in the solver's terms. */
  verified?: {
    tier: string;
    theme: string;
    line: number[]; // the answer and what follows
    chance: number; // winning chances after the answer, 0..1
    lead: number; // points ahead after the answer
    second: number; // and after the next-best move
    secondChance: number;
    obvious: number; // how readily a strong network plays the answer, 0..1
    /** The wrong move, then its refutation. `cost` is the points it loses, set
     * when the winning chances alone don't show the damage. */
    traps: { line: number[]; chance: number; cost?: number }[];
  };
};
/** A 9 × 9 position drawn in text: x Black, o White, short rows left empty. */
export function diagram(rows: string[]) {
  const p = initial(9);
  p.board = rows
    .join("")
    .padEnd(81, ".")
    .split("")
    .map((s) => (s === "o" ? 2 : s === "x" ? 1 : 0)) as Cell[];
  p.hashes = [p.board.join("")];
  return p;
}
/** The positions Learn lets a player try. */
export const exercises: Puzzle[] = [
  {
    id: "learn-liberty",
    name: "One last liberty",
    task: "Capture the white stone.",
    lesson: "Surround a stone on all four sides to capture it.",
    start: diagram([
      ".........",
      ".........",
      ".........",
      "....x....",
      "...xox...",
    ]),
    targets: [49],
  },
  {
    id: "learn-edge",
    name: "Along the edge",
    task: "Capture both white stones.",
    lesson: "The edge closes one side for you.",
    start: diagram(["..xoo....", "...xx...."]),
    targets: [5],
  },
  {
    id: "learn-eyes",
    name: "Two eyes",
    task: "Make two separate eyes to live.",
    lesson: "White cannot take both eyes in one move.",
    start: diagram(["x...xo...", "xxxxxo...", "oooooo..."]),
    targets: [2],
  },
  {
    id: "learn-corner",
    name: "The first stone",
    task: "Place your first stone in a corner of the board.",
    lesson: "Two edges already shelter it. In the middle it would have none.",
    start: diagram([]),
    // The third and fourth lines of every corner.
    targets: [2, 3, 5, 6].flatMap((y) => [2, 3, 5, 6].map((x) => y * 9 + x)),
  },
  {
    id: "learn-ko",
    name: "The fight that repeats",
    task: "Capture the white stone in the centre.",
    lesson:
      "Now White can’t take straight back at E5: that would repeat the board. This is ko.",
    start: diagram([
      ".........",
      ".........",
      ".........",
      "....xo...",
      "...xo.o..",
      "....xo...",
    ]),
    targets: [41],
  },
];
// Derive the exercise from an actual position, accepting every best immediate capture.
export function fromGame(g: Game): Puzzle | null {
  const { size, moves } = g.pos;
  let start = initial(size, g.pos);
  let exercise: Puzzle | null = null;
  for (const [i, move] of moves.entries()) {
    if (
      i > 1 &&
      (g.mode !== "solo" || start.turn === (g.side ?? 1)) &&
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
          id: "game-" + g.id + "-" + i,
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

// The verified puzzles. Every JSON file in data/puzzles is loaded on demand and
// joined into one list, so a new drop from scripts/generate_moku_puzzles_katago.py
// needs no code. `tests/bank.test.ts` replays every line in every file.
import { point, pointIndex } from "./geometry";
import { group, initial, refusal, rulesOf } from "./go";
import { moveEffects } from "./tactics";
import { color, type Puzzle } from "./study";
import { about } from "./teacher";
import type { Position, Size } from "./types";

/** One puzzle as the generator writes it. Chances and leads are the solver's. */
interface Entry {
  id: string;
  board_size: Size;
  to_play: "B" | "W";
  komi: number;
  initial_stones: ["B" | "W", string][];
  solution_move: string;
  solution_pv: string[];
  solution_policy: number;
  winrate_best: number;
  winrate_second: number;
  score_lead_best: number;
  score_lead_second: number;
  rank_tier: string;
  tactical_tag: string;
  /** A trap fails on winning chances or, on the larger boards, on points. */
  traps: {
    move: string;
    winrate: number;
    winrate_drop: number;
    score_drop?: number | null;
    refutation_pv: string[];
  }[];
  /** Stones that live or die by the answer, from KataGo's ownership after it
   * and after the most tempting mistake. Written by scripts/puzzles.ts. */
  goal?: { saves: string[]; takes: string[] };
}

/** A search never proves certainty, so the ends stay open. */
const chance = (n: number) =>
  n < 0.01
    ? "under 1%"
    : n > 0.99
      ? "over 99%"
      : Math.round(n * 100) + "%";

/** What the answer is for: the stones at stake, never the point to play. */
function goal(start: Position, answer: number, e: Entry) {
  const me = color(start.turn);
  const now = moveEffects(start, answer);
  const at = (stones: number[]) => {
    const whose = color(start.board[stones[0]]).toLowerCase();
    const n = stones.length;
    return `${n === 1 ? "the" : n} ${whose} stone${n === 1 ? "" : "s"} at ${point(stones[0], start.size)}`;
  };
  /** The biggest chain among the stones KataGo sees change hands. */
  const chain = (names: string[] = []) =>
    names
      .map((v) => group(start, pointIndex(v, start.size)!).stones)
      .sort((a, b) => b.length - a.length)[0];
  if (now?.captured.length) return "Capture " + at(now.captured);
  const saved = chain(e.goal?.saves);
  if (saved) return "Save " + at(saved);
  const taken = chain(e.goal?.takes);
  if (taken) return "Trap " + at(taken);
  if (now && now.connects > 1) return `Connect ${me}’s groups`;
  if (e.score_lead_best >= 0.5 && e.score_lead_second < 0)
    return `Keep ${me} ${about(e.score_lead_best)} ahead`;
  const gain = e.score_lead_best - e.score_lead_second;
  return gain < 0.5
    ? `Keep ${me}’s winning chances at ${chance(e.winrate_best)}`
    : `Win ${about(gain)} for ${me}`;
}

const themes: Record<string, string> = {
  "atari-capture": "Atari and capture",
  "ladder-net": "Ladders and nets",
  "life-and-death": "Life and death",
  semeai: "Capturing race",
  tesuji: "Tesuji",
  endgame: "Endgame",
  snapback: "Snapback",
  ko: "Ko",
};
export const themeName = (tag: string) => themes[tag] ?? tag;
/** The first rung: the captures and rescues made for people new to Go. */
const beginner = "beginner";
/** "10 kyu" for 10k, "3 dan and up" for 3d+. */
export const tierName = (tier: string) =>
  tier === beginner
    ? "Beginner"
    : tier.replace("k", " kyu").replace("d", " dan").replace("+", " and up");
/** Weakest first: beginner, 25k, 10k, 1k, 3d+. */
export const tierOrder = (tier: string) =>
  tier === beginner
    ? -99
    : parseInt(tier) * (tier.includes("d") ? 1 : -1);
export const themeOrder = (tag: string) => {
  const i = Object.keys(themes).indexOf(tag);
  return i < 0 ? Infinity : i;
};

type File = { version?: string; puzzles: unknown[] };
export function parse(file: File): Puzzle[] {
  const easy = file.version?.startsWith("moku-beginner");
  return (file.puzzles as Entry[]).map((e) => {
    const at = (v: string) =>
      v.toLowerCase() === "pass" ? -1 : pointIndex(v, e.board_size)!;
    const start = initial(e.board_size, rulesOf({ komi: e.komi }));
    for (const [c, v] of e.initial_stones) start.board[at(v)] = c === "B" ? 1 : 2;
    start.turn = e.to_play === "B" ? 1 : 2;
    start.hashes = [start.board.join("")];
    return {
      id: e.id,
      start,
      targets: [at(e.solution_move)],
      task: goal(start, at(e.solution_move), e),
      verified: {
        tier: easy ? beginner : e.rank_tier,
        theme: e.tactical_tag,
        line: e.solution_pv.map(at),
        chance: e.winrate_best,
        lead: e.score_lead_best,
        second: e.score_lead_second,
        secondChance: e.winrate_second,
        obvious: e.solution_policy,
        traps: e.traps.map((t) => ({
          line: [t.move, ...t.refutation_pv].map(at),
          chance: t.winrate,
          // Below the generator's bar for chances, the points are what it costs.
          cost: t.winrate_drop < 0.2 ? t.score_drop! : undefined,
        })),
      },
    };
  });
}

/** Easiest first: by rank, then small boards, then how natural the move looks. */
export function arrange(puzzles: Puzzle[]) {
  const unique = [...new Map(puzzles.map((p) => [p.id, p])).values()];
  return unique.sort(
    (a, b) =>
      tierOrder(a.verified!.tier) - tierOrder(b.verified!.tier) ||
      a.start.size - b.start.size ||
      b.verified!.obvious - a.verified!.obvious,
  ).map((p, i) => ({ ...p, number: i + 1 }));
}

let bank: Promise<Puzzle[]> | undefined;
/** Fetched the first time someone opens Puzzles, never with the board. Plain
 * JSON, not a module: a browser never asks twice for a module that failed. */
export function loadBank() {
  const files = import.meta.glob<string>("../data/puzzles/*.json", {
    query: "?url",
    import: "default",
    eager: true,
  });
  const load = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Puzzles: " + response.status);
    return parse(await response.json());
  };
  bank ??= Promise.all(Object.values(files).map(load)).then(
    (all) => arrange(all.flat()),
    (e) => {
      bank = undefined;
      throw e;
    },
  );
  return bank;
}

export type Say = "task" | "hint" | "point" | "wrong" | "illegal" | "trap" | "solved";
/** Which part of the board a point is in, as you would say it aloud. */
export function region(i: number, size: number) {
  const third = (n: number) => (n * 3 < size ? 0 : n * 3 >= size * 2 ? 2 : 1);
  const x = third(i % size);
  const y = third(Math.floor(i / size));
  if (x === 1 && y === 1) return "in the centre";
  if (y === 1) return x ? "on the right side" : "on the left side";
  if (x === 1) return y ? "along the bottom" : "along the top";
  return `in the ${y ? "lower" : "upper"} ${x ? "right" : "left"}`;
}
/** What Moku says: only the position, the rules and KataGo's figures. */
export function words(
  puzzle: Puzzle,
  say: Say,
  at: number,
): string {
  const { start, verified: v } = puzzle;
  const me = color(start.turn);
  const them = color(3 - start.turn);
  const name = (i: number) => point(i, start.size);
  const leads = (n: number) =>
    Math.abs(n) < 0.5
      ? "the score is even"
      : `${n > 0 ? me : them} leads by ${about(Math.abs(n))}`;
  switch (say) {
    case "task":
      return (
        puzzle.task + (v ? ". One point is clearly better than the rest." : "")
      );
    case "hint":
      return v
        ? `Theme: ${themeName(v.theme).toLowerCase()}. Look ${region(puzzle.targets[0], start.size)}.`
        : `${puzzle.lesson} Look ${region(puzzle.targets[0], start.size)}.`;
    case "point":
      return `Play ${name(puzzle.targets[0])}, ringed on the board.`;
    case "wrong":
      return v
        ? `${name(at)} leaves the best move for ${them}. Another point does much more. Look again, or take a hint.`
        : `${name(at)} doesn’t do it. ${puzzle.task}`;
    case "illegal":
      return refusal(start, at) === "ko"
        ? "Ko: you can’t take that stone back yet."
        : `A stone at ${name(at)} would have no liberties.`;
    case "trap": {
      const trap = v!.traps.find((t) => t.line[0] === at)!;
      const cost =
        trap.cost === undefined
          ? `${me}’s winning chances fall from ${chance(v!.chance)} to ${chance(trap.chance)}`
          : `it costs ${me} ${about(trap.cost)}`;
      return `${name(at)} is tempting, but ${them} answers ${name(trap.line[1])} and ${cost}.`;
    }
    case "solved":
      if (!v) return `${name(at)} does it. ${puzzle.lesson}`;
      // Some answers win the game without changing the score by a point.
      return leads(v.lead) === leads(v.second)
        ? `${name(at)} is the move: it gives ${me} a ${chance(v.chance)} chance of winning. The next-best move gives ${chance(v.secondChance)}.`
        : `${name(at)} is the move: ${leads(v.lead)}. With the next-best move, ${leads(v.second)}.`;
  }
}

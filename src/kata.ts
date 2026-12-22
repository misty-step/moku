// The words KataGo speaks: build its queries and turn its answers into moves,
// readings and verdicts. Everything about Go strength comes from its answers.
import { point as name, pointIndex } from "./geometry";
import { clamp } from "./rank";
import { handicapPoints, mover, type Rules } from "./go";
import type { Color, Line, Read, Size, Verdict } from "./types";

export const vertex = (i: number, size: number) =>
  i < 0 ? "pass" : name(i, size);
export const point = (v: string, size: number) =>
  v === "pass" ? -1 : pointIndex(v, size)!;

export interface KataMove {
  move: string;
  order: number;
  visits: number;
  winrate: number;
  scoreLead: number;
  pv: string[];
}
export interface KataTurn {
  turnNumber: number;
  rootInfo: { winrate: number; scoreLead: number; visits: number };
  moveInfos: KataMove[];
  humanPolicy?: number[];
  ownership?: number[];
}

// Moku's table rules: area scoring, positional superko, no suicide, with no tax.
const rules = {
  ko: "POSITIONAL",
  scoring: "AREA",
  tax: "NONE",
  suicide: false,
  hasButton: false,
  whiteHandicapBonus: "0",
  friendlyPassOk: false,
};

/** KataGo's human-style network knows 20 kyu to 9 dan. */
export function profile(grade: number) {
  const g = Math.round(clamp(grade));
  return g > 0 ? "rank_" + Math.min(g, 20) + "k" : "rank_" + (1 - g) + "d";
}

export function query(
  size: Size,
  moves: number[],
  options: {
    turns: number[];
    visits: number;
    grade?: number;
    ownership?: boolean;
    rules?: Rules;
  },
) {
  const { handicap, komi: points = 6.5 } = options.rules ?? {};
  const human = options.grade !== undefined;
  // From 1 dan up, also read the moves a player of that rank would consider,
  // so each of them has a real evaluation to be weighed by.
  const dan = human && clamp(options.grade!) <= 0;
  return {
    moves: moves.map((m, i) => [
      mover(i, handicap) === 1 ? "B" : "W",
      vertex(m, size),
    ]),
    ...(handicap
      ? {
          initialStones: handicapPoints(size as Size, handicap).map((i) => [
            "B",
            vertex(i, size),
          ]),
          initialPlayer: "W",
        }
      : {}),
    analyzeTurns: options.turns,
    rules,
    komi: points,
    boardXSize: size,
    boardYSize: size,
    maxVisits: options.visits,
    includeOwnership: !!options.ownership,
    includePolicy: human,
    overrideSettings: human
      ? {
          humanSLProfile: profile(options.grade!),
          ...(dan && {
            humanSLRootExploreProbWeightless: 0.5,
            humanSLCpuctPermanent: 2,
          }),
        }
      : undefined,
  };
}

const ranked = (turn: KataTurn) =>
  [...turn.moveInfos].sort((a, b) => a.order - b.order);

/** Pick the move a player of this grade would play. Up to 1 kyu that is one
 * draw from the human-style network, the closest match KataGo documents.
 * Below 20 kyu the same draw runs hotter, since no weaker profile exists.
 * From 1 dan up each candidate is also weighed by the points its real
 * evaluation gives away, more strictly with each rank. */
export function choose(
  turn: KataTurn,
  size: Size,
  mover: Color,
  grade: number,
  passes: number,
  random = Math.random,
): number {
  const lead = (m: KataMove) => (mover === 1 ? 1 : -1) * m.scoreLead;
  const moves = ranked(turn);
  const best = moves[0];
  if (!best || best.move === "pass") return -1;
  const pass = moves.find((m) => m.move === "pass");
  if (pass && passes && lead(best) - lead(pass) < 0.5) return -1;
  const read = new Map(moves.map((m) => [point(m.move, size), m]));
  const human = turn.humanPolicy;
  if (!human) throw new Error("The human-style network did not answer.");
  const g = clamp(grade);
  const heat = g > 20 ? 1 + 0.15 * (g - 20) : 1;
  const tolerance = g <= 0 ? 5 + 0.45 * g : Infinity;
  // Once passing is nearly as good as anything, the game is being tidied up:
  // only moves the search has confirmed cost nothing are worth playing.
  const closing = !!pass && lead(best) - lead(pass) < 3;
  const options: [number, number][] = [];
  let total = 0;
  // Heat flattens the draw for beginners. A floor keeps the extra mistakes to
  // moves a 20 kyu player might really choose, not stray stones on the edge.
  let top = 0;
  for (let i = 0; i < size * size; i++) top = Math.max(top, human[i]);
  const floor = heat > 1 ? top / 50 : 0;
  for (let i = 0; i < size * size; i++) {
    if (!(human[i] > floor)) continue;
    let weight = human[i] ** (1 / heat);
    const known = read.get(i);
    const cost = known ? Math.max(0, lead(best) - lead(known)) : Infinity;
    if (closing && cost > 1) continue;
    if (tolerance !== Infinity) {
      if (!known) continue;
      weight *= Math.exp(-cost / tolerance);
    }
    options.push([i, weight]);
    total += weight;
  }
  if (!total) return point(best.move, size);
  let pick = random() * total;
  for (const [i, weight] of options) if ((pick -= weight) <= 0) return i;
  return options[options.length - 1][0];
}

function line(m: KataMove, size: Size): Line {
  return {
    move: point(m.move, size),
    pv: m.pv.slice(0, 10).map((v) => point(v, size)),
    winrate: m.winrate,
    score: m.scoreLead,
    visits: m.visits,
  };
}

/** The top candidates with the lines behind them: three for Ask Moku, five
 * for the coach. */
export function reading(
  turn: KataTurn,
  size: Size,
  next?: { move: number; turn: KataTurn },
  count = 3,
): Read {
  const moves = ranked(turn);
  const solid = moves.filter((m) => m.visits > 1);
  const result: Read = {
    winrate: turn.rootInfo.winrate,
    score: turn.rootInfo.scoreLead,
    visits: turn.rootInfo.visits,
    lines: (solid.length ? solid : moves)
      .slice(0, count)
      .map((m) => line(m, size)),
    ownership: turn.ownership?.map((o) => Math.round(o * 9)),
  };
  if (next) {
    const child = moves.find(
      (m) => point(m.move, size) === next.move && m.visits > 1,
    );
    result.game = {
      move: next.move,
      winrate: child?.winrate ?? next.turn.rootInfo.winrate,
      score: child?.scoreLead ?? next.turn.rootInfo.scoreLead,
    };
  }
  return result;
}

/** Judge the move just played against the engine's own choice a turn earlier. */
export function verdict(
  before: KataTurn,
  after: KataTurn,
  played: number,
  size: Size,
  mover: Color,
): Verdict | undefined {
  const sign = mover === 1 ? 1 : -1;
  const moves = ranked(before);
  const best = moves[0];
  if (!best) return;
  const child = moves.find(
    (m) => point(m.move, size) === played && m.visits > 1,
  );
  const winrate = child?.winrate ?? after.rootInfo.winrate;
  const score = child?.scoreLead ?? after.rootInfo.scoreLead;
  const same = point(best.move, size) === played;
  return {
    preWinrate: before.rootInfo.winrate,
    ply: before.turnNumber,
    played,
    best: line(best, size),
    loss: same ? 0 : Math.max(0, sign * (best.scoreLead - score)),
    drop: same ? 0 : Math.max(0, sign * (best.winrate - winrate)),
    gap: moves[1]
      ? Math.max(0, sign * (best.scoreLead - moves[1].scoreLead))
      : 0,
    winrate,
    score,
  };
}

/** A big change in winning chances always matters. A points-only swing
 * matters only while both players still have a real chance to win. KataGo
 * reports Black's odds; this symmetric interval works for either mover. */
export function isKeyMoment(v: Verdict) {
  const pre = v.preWinrate ?? v.best.winrate;
  return (
    v.drop + Number.EPSILON >= 0.15 ||
    (v.loss >= 5 && pre >= 0.05 && pre <= 0.95)
  );
}

// What the rules alone say is happening: captures, ataris, ko and which stones
// actually touch. The coach is told these, the free cues and the hint use them,
// so nobody has to guess a tactic from a list of coordinates.
import { group, neighbors, play } from "./go";
import { point as name } from "./geometry";
import type { Color, Game, Position } from "./types";

const color = (c: number) => (c === 1 ? "Black" : "White");

/** Every chain on the board once. */
function chains(p: Position) {
  const seen = new Set<number>();
  const out: { color: Color; stones: number[]; liberties: number[] }[] = [];
  p.board.forEach((stone, i) => {
    if (!stone || seen.has(i)) return;
    const g = group(p, i);
    g.stones.forEach((j) => seen.add(j));
    out.push({ color: stone, ...g });
  });
  return out;
}

/** Points the last move cleared. */
export function lastCaptured(p: Position): number[] {
  const before = p.hashes.at(-2);
  if (!before || (p.moves.at(-1) ?? -1) < 0) return [];
  return p.board.flatMap((c, i) => (!c && before[i] !== "0" ? [i] : []));
}

/** Empty points forbidden by positional superko for the player to move,
 * checking points cleared by the last move first. */
export function koPoints(p: Position): number[] {
  if (p.passes >= 2 || !p.hashes.length) return [];
  const seen = new Set(p.hashes);
  const noKo = { ...p, hashes: [] as string[] };
  const taken = lastCaptured(p);
  const order = [
    ...taken,
    ...p.board.flatMap((c, i) => (c === 0 && !taken.includes(i) ? [i] : [])),
  ];
  const banned: number[] = [];
  for (const i of order) {
    if (p.board[i] !== 0) continue;
    const next = play(noKo, i);
    if (next && seen.has(next.hashes[0])) banned.push(i);
  }
  return banned;
}

/** The point the player to move may not retake yet, if there is one. */
export function koPoint(p: Position): number | undefined {
  return koPoints(p)[0];
}

/** True when the opponent stone now at `taken` was placed by a single-stone
 * capture of `p.turn`'s stone at `i` (opening a ko) and `i` stayed empty since. */
function isKoRetake(p: Position, i: number, taken: number): boolean {
  const me = String(p.turn);
  const opp = String(3 - p.turn);
  const { hashes } = p;
  for (let k = hashes.length - 2; k >= 0; k--) {
    const before = hashes[k];
    const after = hashes[k + 1];
    if (before[taken] === "0" && after[taken] === opp) {
      if (before[i] !== me || after[i] !== "0") return false;
      for (let j = 0; j < before.length; j++) {
        if (j !== i && j !== taken && before[j] !== after[j]) return false;
      }
      for (let m = k + 1; m < hashes.length; m++) {
        if (hashes[m][i] !== "0") return false;
      }
      return true;
    }
  }
  return false;
}

/** Diagonal points are near each other but do not touch along the lines. */
function diagonals(size: number, i: number) {
  const x = i % size;
  const y = Math.floor(i / size);
  return [
    [x - 1, y - 1],
    [x + 1, y - 1],
    [x - 1, y + 1],
    [x + 1, y + 1],
  ].flatMap(([a, b]) =>
    a >= 0 && b >= 0 && a < size && b < size ? [b * size + a] : [],
  );
}

/** What playing `i` in `p` does. Null when it isn't a legal stone. */
export function moveEffects(p: Position, i: number) {
  if (i < 0) return null;
  const next = play(p, i);
  if (!next) return null;
  const me = p.turn;
  const captured = p.board.flatMap((c, j) => (c && !next.board[j] ? [j] : []));
  const own = group(next, i);
  const saved = chains(p)
    .filter((c) => c.color === me && c.liberties.length === 1)
    .filter((c) => c.stones.every((j) => next.board[j] === me))
    .filter((c) => group(next, c.stones[0]).liberties.length > 1);
  const atari = chains(next).filter(
    (c) =>
      c.color !== me &&
      c.liberties.length === 1 &&
      group(p, c.stones[0]).liberties.length > 1,
  );
  const taken = captured.length === 1 ? captured[0] : undefined;
  const ko =
    taken !== undefined &&
    own.stones.length === 1 &&
    own.liberties.length === 1;
  const near = neighbors(p.size, i);
  return {
    captured,
    saved,
    atari,
    selfAtari: own.liberties.length === 1,
    takesKo: ko,
    // The stone we capture here took our stone from `i` in a 1-stone ko.
    retakesKo: ko && taken !== undefined && isKoRetake(p, i, taken),
    connects: chains(p).filter(
      (c) => c.color === me && c.stones.some((j) => near.includes(j)),
    ).length,
    touching: near.filter((j) => p.board[j] && p.board[j] !== me),
    joining: near.filter((j) => p.board[j] === me),
    diagonal: diagonals(p.size, i).filter((j) => p.board[j]),
  };
}

/** The same, in coordinates, for the coach. */
export function moveFacts(p: Position, i: number) {
  const e = moveEffects(p, i);
  const v = (list: number[]) => list.map((j) => name(j, p.size));
  if (!e) return i < 0 ? { move: "pass" } : { move: name(i, p.size) };
  return {
    move: name(i, p.size),
    captures: v(e.captured),
    saves_from_atari: e.saved.map((c) => v(c.stones)),
    puts_opponent_in_atari: e.atari.map((c) => v(c.stones)),
    leaves_itself_in_atari: e.selfAtari,
    takes_a_ko: e.takesKo,
    retakes_the_ko: e.retakesKo,
    touches_own_stones: v(e.joining),
    touches_opponent_stones: v(e.touching),
    diagonal_to_but_not_touching: v(e.diagonal),
  };
}

export function boardFacts(p: Position) {
  const v = (list: number[]) => list.map((j) => name(j, p.size));
  const ko = koPoint(p);
  return {
    stones_in_atari: chains(p)
      .filter((c) => c.liberties.length === 1)
      .map((c) => ({
        color: color(c.color),
        stones: v(c.stones),
        last_liberty: name(c.liberties[0], p.size),
      })),
    last_move_captured: v(lastCaptured(p)),
    ko_point_forbidden_now: ko === undefined ? null : name(ko, p.size),
  };
}

const list = (p: Position, stones: number[]) => {
  const names = stones.slice(0, 3).map((i) => name(i, p.size));
  return names.join(", ") + (stones.length > 3 ? "…" : "");
};
const count = (n: number) => (n === 1 ? "a stone" : n + " stones");

/** One plain reason a move is worth playing, from the rules and the engine's
 * own numbers. */
export function reason(p: Position, i: number, ahead: number): string {
  if (i < 0) return "Nothing is left worth playing, so passing is best.";
  const e = moveEffects(p, i);
  const them = color(3 - p.turn);
  if (e) {
    if (e.retakesKo) return "It takes back the ko.";
    if (e.captured.length) return `It captures ${count(e.captured.length)}.`;
    if (e.saved.length)
      return `It saves your stones at ${list(p, e.saved[0].stones)} from capture.`;
    if (e.atari.length)
      return `It puts ${them}’s stones at ${list(p, e.atari[0].stones)} in atari: one liberty left.`;
    if (e.connects > 1) return "It connects your groups.";
    if (e.touching.length)
      return `It presses on ${them}’s stone at ${list(p, e.touching.slice(0, 1))}.`;
  }
  return ahead >= 1
    ? `KataGo rates it about ${Math.round(ahead)} ${Math.round(ahead) === 1 ? "point" : "points"} better than its next choice.`
    : "It claims open space. A few other moves are about as good.";
}

/** Beginner ranks are 30 kyu to 15 kyu (matching coach.ts levelOf), or unranked. */
export const isBeginnerRank = (grade?: number, known = false): boolean =>
  !known || grade === undefined || !Number.isFinite(grade) || grade > 14.5;

export interface CuePolicy {
  mode: Game["mode"];
  review: boolean;
  ended: boolean;
  passes: number;
  beginnerCues: boolean;
  known: boolean;
  grade?: number;
}

/** Threatened-stone highlights and beginner cues appear only in live solo games
 * when Beginner cues are explicitly enabled and the player is unranked or at a
 * beginner rank (30k-15k). Local 2-player, online friend games, stronger ranks
 * and coaching voices never force highlights on. */
export function showBeginnerCues(policy: CuePolicy): boolean {
  return (
    policy.mode === "solo" &&
    !policy.review &&
    !policy.ended &&
    policy.passes < 2 &&
    policy.beginnerCues &&
    isBeginnerRank(policy.grade, policy.known)
  );
}

/** The free, plain-language warning about captures, atari and ko. `me` is the
 * player's colour against Moku, or null when two people share the board.
 * Own threatened stones are kept distinct from opponent ataris so opponent
 * stones are never marked identically to the player's own. */
export function cue(p: Position, me: Color | null) {
  const taken = lastCaptured(p);
  const said: string[] = [];
  const last = (3 - p.turn) as Color;
  const owner = (c: Color, start = true) => {
    const s = me === null ? color(c) + "’s" : c === me ? "Your" : "Moku’s";
    return start ? s : s[0].toLowerCase() + s.slice(1);
  };
  if (taken.length)
    said.push(
      `${me === null ? color(last) : last === me ? "You" : "Moku"} captured ${count(taken.length)}.`,
    );
  const threatened = chains(p).filter((c) => c.liberties.length === 1);
  // The player to move cares about their own stones first.
  const mine = me ?? p.turn;
  const ownThreatened = threatened.filter((c) => c.color === mine);
  const oppThreatened = threatened.filter((c) => c.color !== mine);
  const ownAtari = new Set<number>();
  const opponentAtari = new Set<number>();
  ownThreatened.forEach((c) => c.stones.forEach((i) => ownAtari.add(i)));
  oppThreatened.forEach((c) => c.stones.forEach((i) => opponentAtari.add(i)));
  const atariLine = (c: (typeof threatened)[number]) =>
    `Atari: ${owner(c.color, false)} ${c.stones.length === 1 ? "stone" : "stones"} at ${list(p, c.stones)} ${c.stones.length === 1 ? "has" : "have"} one liberty left.`;
  const ko = koPoint(p);
  const showKo = ko !== undefined && (me === null || p.turn === me);
  if (showKo) {
    if (ownThreatened.length) said.push(atariLine(ownThreatened[0]));
    said.push(`Ko: no retaking at ${name(ko, p.size)} yet.`);
  } else {
    for (const c of [...ownThreatened, ...oppThreatened]) {
      if (said.length >= 2) break;
      said.push(atariLine(c));
    }
  }
  return {
    text: said.join(" "),
    atari: [...ownAtari],
    ownAtari: [...ownAtari],
    opponentAtari: [...opponentAtari],
  };
}

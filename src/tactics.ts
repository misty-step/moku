// What the rules alone say is happening: captures, ataris, ko and which stones
// actually touch. The coach is told these, the free cues and the hint use them,
// so nobody has to guess a tactic from a list of coordinates.
import { group, neighbors, play, refusal } from "./go";
import { point as name } from "./geometry";
import type { Color, Position } from "./types";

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

/** The point the player to move may not retake yet, if there is one. */
export function koPoint(p: Position): number | undefined {
  const taken = lastCaptured(p);
  return taken.length === 1 && !play(p, taken[0]) && refusal(p, taken[0]) === "ko"
    ? taken[0]
    : undefined;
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
    // This point lost a stone of ours earlier: taking back a ko.
    retakesKo: ko && p.moves.includes(i),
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

/** The free, plain-language warning about captures, atari and ko. `me` is the
 * player's colour against Moku, or null when two people share the board. */
export function cue(p: Position, me: Color | null) {
  const taken = lastCaptured(p);
  const said: string[] = [];
  const atari = new Set<number>();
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
  threatened.forEach((c) => c.stones.forEach((i) => atari.add(i)));
  // The player to move cares about their own stones first.
  const mine = me ?? p.turn;
  for (const c of [...threatened].sort(
    (a, b) => Number(b.color === mine) - Number(a.color === mine),
  )) {
    if (said.length >= 2) break;
    said.push(
      `Atari: ${owner(c.color, false)} ${c.stones.length === 1 ? "stone" : "stones"} at ${list(p, c.stones)} ${c.stones.length === 1 ? "has" : "have"} one liberty left.`,
    );
  }
  if (koPoint(p) !== undefined && (me === null || p.turn === me))
    said.splice(1, 1, `Ko: no retaking at ${name(koPoint(p)!, p.size)} yet.`);
  return { text: said.join(" "), atari: [...atari] };
}

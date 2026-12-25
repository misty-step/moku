import { group, initial, komi, mover, play, validRules } from "./go";
import { koPoints } from "./tactics";
import type { Game, Position } from "./types";

export const positionPrefix = "#position=";

// The challenge is exactly one ply. Never serialize a Game, SGF, account,
// invite, move list or analysis. The fragment stays in the browser. The
// answers are hidden in play, not secret from someone decoding the link.
const version = 1;
const header = 13;
const limit = Math.ceil(((header + Math.ceil(19 ** 2 / 4) + 1) * 4) / 3);
const base64url = (bytes: number[]) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

// Catch accidental edits, not a signature.
const check = (bytes: number[]) =>
  bytes.reduce((sum, byte) => (sum * 31 + byte) & 255, 0);

const pair = (n: number) => [n >> 8, n & 255];

export function positionToken(p: Position, played: number, best?: number) {
  if (p.moves.length > 65535 || !play(p, played)) return null;
  const last = p.moves.at(-1);
  const bytes = [
    version,
    p.size,
    p.turn,
    p.handicap ?? 0,
    (p.komi ?? komi) * 2,
    ...pair(p.moves.length),
    ...pair(last === undefined ? 0 : last + 2),
    ...pair(played + 2),
    ...pair(best !== undefined && play(p, best) ? best + 2 : 0),
  ];
  // Two bits per intersection. The fourth value means this empty point
  // would repeat an earlier board. No other history can affect one move.
  const forbidden = new Set(koPoints(p));
  p.board.forEach((stone, i) => {
    const cell = forbidden.has(i) ? 3 : stone;
    if (i % 4 === 0) bytes.push(0);
    bytes[bytes.length - 1] |= cell << ((i % 4) * 2);
  });
  return base64url([...bytes, check(bytes)]);
}

export function readPosition(token: string) {
  if (token.length > limit || !/^[\w-]+$/.test(token) || token.length % 4 === 1)
    return null;
  const bytes = Array.from(
    atob(token.replaceAll("-", "+").replaceAll("_", "/")),
    (c) => c.charCodeAt(0),
  );
  if (base64url(bytes) !== token || bytes.pop() !== check(bytes)) return null;
  const [v, n, turn, handicap, halfPoints] = bytes;
  const komi = halfPoints / 2;
  if (
    v !== version ||
    (n !== 9 && n !== 13 && n !== 19) ||
    bytes.length !== header + Math.ceil((n * n) / 4) ||
    // Each supported board has one intersection in its final byte.
    bytes.at(-1)! > 3 ||
    !validRules(handicap, komi)
  )
    return null;

  const word = (i: number) => bytes[i] * 256 + bytes[i + 1];
  const ply = word(5);
  const last = word(7) - 2;
  const played = word(9) - 2;
  const best = word(11) ? word(11) - 2 : undefined;
  const side = mover(ply, handicap);
  if (turn !== side || (ply === 0) !== (last === -2)) return null;
  const p = initial(n, { handicap, komi });
  p.turn = side;
  // Only the last stone is needed by Board. This is a snapshot for play(),
  // never a replayable record for the library or engine.
  p.moves = ply ? [last] : [];
  p.passes = last === -1 ? 1 : 0;
  const forbidden: number[] = [];
  for (let i = 0; i < n * n; i++) {
    const cell = (bytes[header + (i >> 2)] >> ((i % 4) * 2)) & 3;
    if (cell === 3) forbidden.push(i);
    else if (cell === 0 || cell === 1 || cell === 2) p.board[i] = cell;
  }
  if (
    (last >= 0 && p.board[last] !== 3 - turn) ||
    (!ply && (forbidden.length || p.board.join("") !== p.hashes[0])) ||
    p.board.some((stone, i) => stone && !group(p, i).liberties.length)
  )
    return null;
  p.hashes = [];
  for (const i of forbidden) {
    const after = play(p, i);
    if (!after) return null;
    p.hashes.push(after.board.join(""));
  }
  p.hashes.push(p.board.join(""));
  if (!play(p, played) || (best !== undefined && !play(p, best))) return null;
  return { p, ply, played, best };
}

// Finished games open on the largest recorded loss, or the last placement.
// The scrubber's Latest control still goes all the way to the final board.
export function reviewStart(game: Game) {
  const { moves } = game.pos;
  const moment = game.moments
    ?.filter((m) => m.ply >= 0 && m.ply < moves.length)
    .sort((a, b) => b.loss - a.loss)[0];
  return (
    moment?.ply ??
    Math.max(
      0,
      moves.findLastIndex((i) => i >= 0),
    )
  );
}

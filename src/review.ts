import { mover, replay, score } from "./go";
import { moveFacts } from "./tactics";
import { grounded, plies, wrongSides, type Side } from "./grounding";
import { query, reading, verdict, vertex, type KataTurn } from "./kata";
import { layout } from "./record";
import type { Position } from "./types";

/** Do not trust stored moments or client-supplied evaluations. Read every
 * turn, with up to 768 visits per batch to stay inside the engine timeout. */
export async function gameReview(
  pos: Position,
  analyze: (q: object) => Promise<KataTurn[]>,
  dead?: number[],
  /** The one reading of a position that the board's Ask Moku shows. */
  canonical?: (ply: number) => Promise<KataTurn>,
) {
  const { size, moves } = pos;
  if (moves.length < 3)
    throw new RangeError("Play at least three moves first.");
  // The second pass is scored by Moku's rules, not a hypothetical continuation.
  const ended = pos.passes === 2;
  const played = ended ? moves.slice(0, -1) : moves;
  const turns = Array.from({ length: played.length + 1 }, (_, i) => i);
  const visits = Math.min(32, Math.max(2, Math.floor(768 / turns.length)));
  const readings: KataTurn[] = [];
  // A single batch for ordinary games. At least two visits per turn are
  // needed for a candidate, even in a very long game.
  for (let i = 0; i < turns.length; i += 384) {
    const batch = await analyze(
      query(size, played, {
        turns: turns.slice(i, i + 384),
        visits,
        rules: pos,
      }),
    );
    readings.push(...batch);
  }
  if (ended) {
    const final = score(pos, dead);
    const scoreLead = final.black - final.white;
    readings.push({
      turnNumber: moves.length,
      rootInfo: { winrate: scoreLead > 0 ? 1 : 0, scoreLead, visits: 0 },
      moveInfos: [],
    });
  }
  if (
    readings.length !== moves.length + 1 ||
    readings.some((turn, i) => turn.turnNumber !== i)
  )
    throw new Error("Missing KataGo reading");
  const ranked = moves.map((move, ply) => {
    const before = readings[ply];
    const after = readings[ply + 1];
    // An explored pass normally uses its child estimate. At game end
    // use the actual counted result instead.
    if (ended && ply === played.length) {
      before.moveInfos = before.moveInfos.map((m) =>
        m.move === "pass" ? { ...m, ...after.rootInfo } : m,
      );
    }
    const v = verdict(before, after, move, size, mover(ply, pos.handicap));
    if (!v) throw new Error("Missing KataGo candidates");
    // Rank on the same scales as Key moments: five points or 15% win chance.
    const impact = Math.max(v.drop / 0.15, v.loss / 5);
    return { v, impact };
  });
  const top = ranked
    .sort((a, b) => b.impact - a.impact)
    .slice(0, 5)
    .sort((a, b) => a.v.ply - b.v.ply);
  const inflections = [];
  for (const { v } of top) {
    const before = replay(size, moves.slice(0, v.ply), pos);
    // Name the same better move the board shows when this position is read.
    const best = canonical
      ? reading(await canonical(v.ply), size).lines[0]
      : v.best;
    inflections.push({
      move_number: v.ply + 1,
      mover: mover(v.ply, pos.handicap) === 2 ? "White" : "Black",
      ...layout(before),
      played: vertex(v.played, size),
      tactics: moveFacts(before, v.played),
      best: vertex(best.move, size),
      best_line: best.pv
        .slice(0, 5)
        .map(
          (m, i) =>
            (mover(v.ply + i, pos.handicap) === 2 ? "White " : "Black ") +
            vertex(m, size),
        ),
      points_lost: +v.loss.toFixed(1),
      winrate_lost_percent: Math.round(v.drop * 100),
    });
  }
  return { board_size: size, moves_played: moves.length, inflections };
}

export type GameReview = Awaited<ReturnType<typeof gameReview>>;

export const reviewInstructions = `You are Moku, a calm Go teacher. Coach the learner on this game so far. KataGo has selected the largest changes in the game and supplied them in time order. Give one connected lesson, not a list. Contrast at least two of these moments; if the changes are small, say so. Explain a concrete habit to try. Name Black and White rather than guessing which side the player is.
Use only these facts. Claim a capture, atari or ko only from a move’s tactics; diagonal stones do not touch. Stones are shown before each move. Only played actually happened; best and best_line are KataGo alternatives, not moves played, each marked with the colour that would play it. Give every move to its own colour. Never invent tactics, captures or a result. Name relevant moves using only coordinates from played, best or best_line. Do not quote scores, odds or move numbers. Use plain English, at most 65 words, no heading or markdown.`;

/** Check even lowercase or off-board coordinates. Do not let arbitrary stones
 * from the board layouts serve as evidence of a move, or expose unverified
 * figures or move numbers. No repair call, and no streaming before this check. */
export function checkReview(text: string, review: GameReview) {
  const moves = new Set(
    review.inflections.flatMap((m) => [
      m.played,
      m.best,
      ...m.best_line.map((v) => v.split(" ").at(-1)!),
    ]),
  );
  // Each moment is seen from the side that moved.
  const sides = wrongSides(
    text,
    review.inflections.flatMap((m) => {
      const me = m.mover as Side;
      return [plies(m.played, me, me), plies(m.best_line.join(", "), me, me)];
    }),
    new Set(),
  );
  const named = text.match(/\b[a-z]\d+\b/gi) ?? [];
  const unknown = named.filter((point) => !moves.has(point.toUpperCase()));
  const { numbers } = grounded(text, [...moves]);
  numbers.push(...(text.match(/\b\d+/g) ?? []));
  return {
    moves: unknown,
    numbers,
    sides,
    ok:
      !unknown.length &&
      !numbers.length &&
      !sides.length &&
      named.length > 0,
  };
}

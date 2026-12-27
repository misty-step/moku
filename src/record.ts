// What a stored game record says on its own: who won, how the rank moved, its
// SGF, and the plain facts around each mistake the engine marked. The coach's
// tools and the personal API both read games through here.
import { komi, mover, handicapPoints, replay, score } from "./go";
import { vertex } from "./kata";
import { rankName, standing, type Checkpoint } from "./rank";
import { color, counted, finished, result, won } from "./study";
import type { Color, Game, Position, Stored } from "./types";

const iso = (t?: number) => (t ? new Date(t).toISOString() : null);
const round = (n: number, places = 1) => Number(n.toFixed(places));

/** The record with its board rebuilt, or null when it can't be replayed. */
export function unpack(g: Stored): Game | null {
  try {
    return { ...g, pos: replay(g.pos.size, g.pos.moves, g.pos) };
  } catch {
    return null;
  }
}

/** Which colour the account's owner held. Both, on a shared board. */
const seat = (g: Game): Color | null =>
  g.mode === "solo" ? (g.side ?? 1) : (g.online?.me ?? null);

export function outcome(g: Game) {
  if (!finished(g)) return null;
  const lost = g.resigned || g.online?.timeout;
  const s = score(g.pos, g.dead);
  const winner: Color = lost
    ? ((3 - lost) as Color)
    : s.black > s.white
      ? 1
      : 2;
  const mine = seat(g);
  return {
    winner: color(winner),
    by: g.resigned ? "resignation" : lost ? "time" : "points",
    margin: lost ? null : Math.abs(s.black - s.white),
    text: result(g),
    you_won: mine ? mine === winner : null,
  };
}

/** Rank before and after each ranked game, folded oldest first exactly as the
 * player's own standing is. */
export function ledger(games: Game[], seed?: Checkpoint | null) {
  const ranked = games.filter(counted).sort((a, b) => a.updated - b.updated);
  const wins = ranked.map(won);
  const steps = new Map<string, { before: number | null; after: number }>();
  const cut = seed ? ranked.filter((g) => g.updated <= seed.updated).length : 0;
  // Keep the historical steps, but restart both the estimate and its
  // supporting win/loss record at the latest placement.
  let index = 0;
  const record = (before: number, after: number) => {
    const initial = index === 0 && (!seed || cut > 0);
    steps.set(ranked[index++].id, { before: initial ? null : before, after });
  };
  if (cut) standing(wins.slice(0, cut), undefined, record);
  const recent = wins.slice(cut);
  return {
    steps,
    standing: standing(recent, seed?.grade, record),
    wins: recent.filter(Boolean).length,
  };
}

/** One game as a line of history. */
export function summary(g: Game, steps: ReturnType<typeof ledger>["steps"]) {
  const step = steps.get(g.id);
  const mine = seat(g);
  return {
    id: g.id,
    opponent: {
      solo: "Moku",
      local: "shared board",
      live: "friend, live",
      correspondence: "friend, correspondence",
    }[g.mode],
    board_size: g.pos.size,
    you_played: mine ? color(mine) : "both colours",
    status: finished(g) ? "finished" : "in progress",
    moves_played: g.pos.moves.length,
    started_at: iso(g.started),
    updated_at: iso(g.updated),
    result: outcome(g),
    ranked: !!step,
    rank_before: step && step.before !== null ? rankName(step.before) : null,
    rank_after: step ? rankName(step.after) : null,
    // Stones gained (positive) or given back (negative) by this game.
    rank_change_stones: step
      ? round((step.before ?? 25) - step.after, 2)
      : null,
    key_moments: g.moments?.length ?? 0,
  };
}

const sgfPoint = (i: number, size: number) =>
  i < 0 ? "" : String.fromCharCode(97 + (i % size), 97 + Math.floor(i / size));
export function sgf(g: Game) {
  const end = outcome(g);
  const re = !end
    ? ""
    : end.winner[0] +
      "+" +
      (end.by === "resignation" ? "R" : end.by === "time" ? "T" : end.margin);
  const players =
    g.mode !== "solo"
      ? ["Black", "White"]
      : g.side === 2
        ? ["Moku (KataGo)", "You"]
        : ["You", "Moku (KataGo)"];
  const head = [
    "GM[1]FF[4]CA[UTF-8]AP[Moku]",
    `SZ[${g.pos.size}]KM[${g.pos.komi ?? komi}]RU[Chinese]`,
    g.pos.handicap &&
      `HA[${g.pos.handicap}]AB${handicapPoints(g.pos.size, g.pos.handicap)
        .map((i) => `[${sgfPoint(i, g.pos.size)}]`)
        .join("")}`,
    `PB[${players[0]}]PW[${players[1]}]`,
    `DT[${new Date(g.started ?? g.updated).toISOString().slice(0, 10)}]`,
    re && `RE[${re}]`,
  ];
  const moves = g.pos.moves.map(
    (m, i) =>
      `;${mover(i, g.pos.handicap) === 2 ? "W" : "B"}[${sgfPoint(m, g.pos.size)}]`,
  );
  return `(;${head.filter(Boolean).join("")}${moves.join("")})`;
}

const stones = (p: Position, c: Color) =>
  p.board
    .map((cell, i) => (cell === c ? vertex(i, p.size) : ""))
    .filter(Boolean)
    .join(" ");
/** Where every stone stands, as the coach's tools describe a board. */
export const layout = (p: Position) => ({
  black_stones: stones(p, 1),
  white_stones: stones(p, 2),
});

/** The owner's games, newest first, numbered from 1, each with the moves of
 * theirs that KataGo marked when they were played. Nothing here is a
 * judgment of its own: the better move and its cost are the engine's, and the
 * rest is the record. */
function owned(games: Game[]) {
  return [...games]
    .sort((a, b) => b.updated - a.updated)
    .map((g, i) => {
      const mine = seat(g);
      const { size, moves } = g.pos;
      return {
        game: i + 1,
        g,
        marked: (g.moments ?? [])
          .filter(
            (m) =>
              m.ply < moves.length &&
              (!mine || mover(m.ply, g.pos.handicap) === mine),
          )
          .map((m) => ({
            ply: m.ply,
            move_number: m.ply + 1,
            colour: color(mover(m.ply, g.pos.handicap)),
            played: vertex(moves[m.ply], size),
            engine_choice: vertex(m.best, size),
            points_lost: round(m.loss),
            winrate_lost_percent: Math.round(m.drop * 100),
          })),
      };
    });
}

/** The coach's `get_recent_games`: the player's latest games, newest first. */
export function recent(games: Game[], limit = 3, withMoves = false) {
  const { steps } = ledger(games);
  return owned(games)
    .slice(0, Math.min(5, Math.max(1, limit)))
    .map(({ game, g, marked }) => {
      const s = summary(g, steps);
      return {
        game,
        opponent: s.opponent,
        board_size: s.board_size,
        you_played: s.you_played,
        status: s.status,
        moves_played: s.moves_played,
        result: s.result?.text ?? null,
        you_won: s.result?.you_won ?? null,
        rank_after: s.rank_after,
        marked_mistakes: marked.map(({ ply: _, colour: __, ...m }) => m),
        ...(withMoves && {
          moves: g.pos.moves.map((m) => vertex(m, g.pos.size)).join(" "),
        }),
      };
    });
}

/** The coach's `get_recurring_blunders`: the player's costliest marked
 * mistakes across their recent games, each with the board it was played on
 * and the moves that led to it. Finding what repeats is left to the reader. */
export function blunders(games: Game[], limit = 6) {
  const reviewed = owned(games).slice(0, 10);
  const all = reviewed.flatMap(({ game, g, marked }) =>
    marked.map((m) => ({ game, g, ...m })),
  );
  return {
    games_reviewed: reviewed.length,
    mistakes_marked_by_katago: all.length,
    costliest: [...all]
      .sort((a, b) => b.points_lost - a.points_lost)
      .slice(0, limit)
      .map(({ g, ply, ...m }) => {
        const { size, moves } = g.pos;
        return {
          ...m,
          board_size: size,
          moves_just_before: moves
            .slice(Math.max(0, ply - 4), ply)
            .map((v) => vertex(v, size))
            .join(" "),
          ...layout(replay(size, moves.slice(0, ply), g.pos)),
        };
      }),
  };
}

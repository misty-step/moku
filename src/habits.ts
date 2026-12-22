import type { CoachingStatus } from "./billing";
import { group, initial, play } from "./go";
import { vertex } from "./kata";
import type { Size, Stored } from "./types";

interface Move {
  move: number;
  played: string;
  best?: string;
  loss?: number;
}
interface Example extends Move {
  id: string;
  updated: number;
  size: Size;
}
interface Pattern {
  title: string;
  games: number;
  examples: Example[];
}

export interface HabitReport {
  games: number;
  patterns: Pattern[];
  coaching?: CoachingStatus;
  notice?: string;
  focus?: number;
  practice?: string;
}

// These are observations, not diagnoses: e.g. a one-liberty group can be
// deliberate. Only a recorded engine comparison supports a points claim.
const titles = {
  early: "Lost points in the first ten moves",
  later: "Lost points after move ten",
  exposed: "Played into a group with one liberty",
  pass: "Passed and the opponent kept playing",
  corner: "Opened in a corner",
  edge: "Opened on the first or second line",
  center: "Opened in the center",
  side: "Opened along a side",
};

type Note = keyof typeof titles;
interface Summary {
  size: Size;
  moves: number;
  mine: number | null;
  notes: Partial<Record<Note, Move>>;
}

function opening(i: number, size: Size): Note {
  const x = Math.min(i % size, size - 1 - (i % size));
  const y = Math.min(Math.floor(i / size), size - 1 - Math.floor(i / size));
  const line = size === 9 ? 3 : 4;
  if (Math.min(x, y) < 2) return "edge";
  if (Math.max(x, y) < line) return "corner";
  return Math.min(x, y) < line ? "side" : "center";
}

/** One example per kind per game, derived here from the synced record,
 * never from supplied summaries. An empty string excludes an unfinished or
 * illegal game. Shared boards have no player to attribute a move to. */
export function habitSummary(g: Stored): string {
  if (g.scoring) return "";
  const { size, moves } = g.pos;
  if (
    !g.resigned &&
    !g.online?.timeout &&
    !(moves.at(-1) === -1 && moves.at(-2) === -1)
  )
    return "";
  const mine =
    g.mode === "solo"
      ? (g.side ?? 1)
      : g.mode === "local"
        ? null
        : (g.online?.me ?? null);
  const notes: Summary["notes"] = {};
  const marks = new Map(g.moments?.map((m) => [m.ply, m]));
  let pos = initial(size, g.pos);
  for (const [ply, i] of moves.entries()) {
    const next = play(pos, i);
    if (!next) return "";
    if (pos.turn === mine) {
      const move = { move: ply + 1, played: vertex(i, size) };
      if (i < 0) {
        if (moves[ply + 1] >= 0) notes.pass ??= move;
      } else {
        if (ply < 2) notes[opening(i, size)] = move;
        if (!notes.exposed && group(next, i).liberties.length === 1)
          notes.exposed = move;
      }
      const mark = marks.get(ply);
      const phase = ply < 10 ? "early" : "later";
      if (
        mark &&
        mark.loss >= 1 &&
        mark.loss > (notes[phase]?.loss ?? 0) &&
        mark.best !== i &&
        play(pos, mark.best)
      ) {
        notes[phase] = {
          ...move,
          best: vertex(mark.best, size),
          loss: Number(mark.loss.toFixed(1)),
        };
      }
    }
    pos = next;
  }
  return JSON.stringify({
    size,
    moves: moves.length,
    mine,
    notes,
  } satisfies Summary);
}

/** Recent personal games only. Pre-migration records are replayed once on
 * demand. Neither an old device nor a late backfill may overwrite a new game. */
export async function habits(
  db: D1Database,
  account: string,
): Promise<HabitReport> {
  const report: HabitReport = { games: 0, patterns: [] };
  const repeats = new Map<Note, Example[]>();
  const { results } = await db
    .prepare(
      `
    SELECT id, updated, habits, CASE WHEN habits IS NULL THEN record END AS legacy
    FROM games WHERE account = ? AND (
      CASE WHEN habits IS NULL THEN
        json_extract(record, '$.mode') <> 'local' AND (
          json_extract(record, '$.resigned') OR json_extract(record, '$.online.timeout')
          OR (json_extract(record, '$.pos.moves[#-1]') = -1 AND json_extract(record, '$.pos.moves[#-2]') = -1)
        )
      WHEN habits <> '' THEN json_extract(habits, '$.mine') IS NOT NULL END
    ) ORDER BY updated DESC, id LIMIT 20`,
    )
    .bind(account)
    .all<{
      id: string;
      updated: number;
      habits: string | null;
      legacy: string | null;
    }>();
  const backfill: D1PreparedStatement[] = [];
  for (const { id, updated, habits, legacy } of results) {
    const text = habits ?? habitSummary(JSON.parse(legacy!));
    if (habits === null)
      backfill.push(
        db
          .prepare(
            "UPDATE games SET habits=? WHERE account=? AND id=? AND updated=? AND habits IS NULL",
          )
          .bind(text, account, id, updated),
      );
    if (!text) continue;
    const { size, mine, notes } = JSON.parse(text) as Summary;
    if (!mine) continue;
    report.games++;
    for (const [kind, move] of Object.entries(notes)) {
      const key = kind as Note;
      const examples = repeats.get(key) ?? [];
      examples.push({ ...move, id, updated, size });
      repeats.set(key, examples);
    }
  }
  if (backfill.length) await db.batch(backfill);
  if (report.games >= 3) {
    for (const [kind, examples] of repeats) {
      if (examples.length >= 2)
        report.patterns.push({
          title: titles[kind],
          games: examples.length,
          examples: examples.slice(0, 2),
        });
    }
    report.patterns.sort((a, b) => b.games - a.games);
  }
  return report;
}

// Give the model a closed set of exercises to choose from. It may prioritize
// a pattern and pick what to study, never write history or invent a number.
export function exercises(report: HabitReport) {
  return report.patterns.flatMap(({ title, games, examples }, focus) => {
    const { played, best } = examples[0];
    const questions = best
      ? [
          `Before move ${examples[0].move}, compare ${played} with ${best}. Which gives your stones more room?`,
          `Replay ${best} instead of ${played}. Where would you answer as the opponent?`,
        ]
      : title === titles.exposed
        ? [
            `After ${played}, find the last empty point next to your group. Can your opponent take it?`,
            `Before ${played}, can you connect to another group for more room?`,
          ]
        : title === titles.pass
          ? [
              "Look at the move after your pass. Was there still room to gain territory?",
              "Replay the turn before you passed. Which stones still need defending?",
            ]
          : [
              `After ${played}, where could your opponent limit your space?`,
              `Compare ${played} with a different opening. Which makes it easier to surround territory?`,
            ];
    return questions.map((practice) => ({
      focus,
      title,
      games,
      practice,
      examples: examples.map(({ size, move, played, best, loss }) => ({
        size,
        move,
        played,
        best,
        loss,
      })),
    }));
  });
}
export type Exercises = ReturnType<typeof exercises>;
export const habitInstructions = `You are Moku, a Go teacher. Choose one practice question for the learner based on their repeated patterns. Weigh the recorded point losses, frequency across distinct games, and how useful each question is for the examples. Prefer actionable corrections to neutral opening preferences. Reply with ONLY the option number, starting at 1, no other text.`;

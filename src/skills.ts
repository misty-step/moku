import { group, initial, mover, neighbors, play } from "./go";
import { finished } from "./study";
import type { Game, MoveCheck, Stored, Verdict } from "./types";

// A mark in the old record tells us about one mistake, never how many
// other moves KataGo actually saw. Keep both outcomes from now on.
export const worthNoting = (v: Pick<Verdict, "loss" | "drop">) =>
  v.loss >= 2 || v.drop >= 0.06;

export function checkedMove(g: Game, v: Verdict): MoveCheck[] | undefined {
  const { ply, played, loss, drop } = v;
  if (
    played < 0 ||
    ply !== g.pos.moves.length - 1 ||
    g.pos.moves[ply] !== played ||
    !Number.isFinite(loss) ||
    loss < 0 ||
    !Number.isFinite(drop) ||
    drop < 0 ||
    drop > 1
  )
    return g.checks;
  return [
    ...(g.checks ?? []).filter(([i]) => i < ply),
    [ply, played, !worthNoting(v)],
  ];
}

// Used both on the way into the account and when reading local records.
export function moveChecks(g: Stored): MoveCheck[] {
  if (g.mode !== "solo" || !Array.isArray(g.checks)) return [];
  const valid = new Map<number, MoveCheck>();
  const { moves, handicap } = g.pos;
  for (const check of g.checks) {
    if (!Array.isArray(check)) continue;
    const [ply, played, steady] = check;
    if (
      !Number.isInteger(ply) ||
      ply < 0 ||
      !Number.isInteger(played) ||
      played < 0 ||
      moves[ply] !== played ||
      mover(ply, handicap) !== (g.side ?? 1) ||
      typeof steady !== "boolean"
    )
      continue;
    valid.set(ply, [ply, played, steady]);
  }
  return [...valid.values()];
}

export interface PuzzleStart {
  id: string;
  theme: string;
  first: boolean;
}

function sample() {
  return { hits: 0, total: 0, games: 0 };
}
type Sample = ReturnType<typeof sample>;
function tally(sample: Sample, hit: boolean) {
  sample.total++;
  if (hit) sample.hits++;
}

function gameSamples(g: Game) {
  const mine =
    g.mode === "solo"
      ? (g.side ?? 1)
      : (g.mode === "live" || g.mode === "correspondence") && g.online?.joined
        ? g.online.me
        : null;
  if (!mine || !finished(g) || g.scoring) return;
  const liberties = sample(),
    opening = sample(),
    later = sample();
  const checks = new Map(moveChecks(g).map(([i, , steady]) => [i, steady]));
  let pos = initial(g.pos.size, g.pos);
  for (const [ply, move] of g.pos.moves.entries()) {
    const next = play(pos, move);
    if (!next) return;
    if (pos.turn === mine && move >= 0) {
      // Excluding captures avoids treating a ko capture as self-atari.
      if (
        next.captures[mine - 1] === pos.captures[mine - 1] &&
        neighbors(pos.size, move).some((n) => pos.board[n] === 3 - mine)
      )
        tally(liberties, group(next, move).liberties.length > 1);
      const steady = checks.get(ply);
      if (steady !== undefined) tally(ply < 10 ? opening : later, steady);
    }
    pos = next;
  }
  return { liberties, opening, later };
}

export const minimum = { moves: 10, games: 3, puzzles: 5 };

type Source = "contact" | "katago" | "puzzle";
function axis(name: string, s: Sample, source: Source) {
  const puzzles = source === "puzzle";
  const gamesNeeded = puzzles ? 0 : Math.max(0, minimum.games - s.games);
  const needed = Math.max(
    0,
    (puzzles ? minimum.puzzles : minimum.moves) - s.total,
  );
  return {
    name,
    ...s,
    source,
    gamesNeeded,
    needed,
    score: gamesNeeded || needed ? null : (5 * s.hits) / s.total,
  };
}

export function skillMap(
  games: Game[],
  solved: ReadonlySet<string>,
  starts: PuzzleStart[],
) {
  const totals = { liberties: sample(), opening: sample(), later: sample() };
  const seen = new Set<string>();
  for (const game of games) {
    if (seen.has(game.id)) continue;
    seen.add(game.id);
    const samples = gameSamples(game);
    if (!samples) continue;
    for (const key of ["liberties", "opening", "later"] as const) {
      const s = samples[key];
      if (!s.total) continue;
      totals[key].games++;
      totals[key].total += s.total;
      totals[key].hits += s.hits;
    }
  }
  const capture = sample(),
    life = sample();
  const counted = new Set<string>();
  for (const start of starts) {
    if (
      !start ||
      typeof start.first !== "boolean" ||
      !solved.has(start.id) ||
      counted.has(start.id)
    )
      continue;
    counted.add(start.id);
    if (start.theme === "atari-capture") tally(capture, start.first);
    if (start.theme === "life-and-death") tally(life, start.first);
  }
  return [
    axis("Liberties", totals.liberties, "contact"),
    axis("Capture", capture, "puzzle"),
    axis("Life & death", life, "puzzle"),
    axis("Later play", totals.later, "katago"),
    axis("Opening", totals.opening, "katago"),
  ];
}

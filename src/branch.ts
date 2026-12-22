import { group, play, score } from "./go";
import { point, vertex, query, reading, type KataTurn } from "./kata";
import { layout } from "./record";
import { boardFacts, moveFacts } from "./tactics";
import type { Position, Line } from "./types";

export type Comparison = {
  lines: Line[];
  forced: number[][];
  text: string | null;
};

const coord = (p: Position, v: unknown) => {
  if (typeof v !== "string") return NaN;
  if (v.toLowerCase() === "pass") return -1;
  const i = point(v.toUpperCase(), p.size);
  return i >= 0 && i < p.board.length && vertex(i, p.size) === v.toUpperCase()
    ? i
    : NaN;
};

export function extend(root: Position, moves: number[]) {
  let p = root;
  for (const move of moves) {
    const next = play(p, move);
    if (!next) return null;
    p = next;
  }
  return p;
}

type Search = (q: object) => Promise<KataTurn[]>;

/** Force every move in the question, even when it never appeared in a
 * candidate list. Only KataGo chooses what follows the forced prefix. */
export async function searchLine(
  root: Position,
  forced: number[],
  search: Search,
): Promise<Line> {
  const p = extend(root, forced);
  if (!p || !forced.length) throw new RangeError("Illegal variation");
  const pv = forced.slice();
  if (p.passes === 2) {
    const final = score(p);
    const lead = final.black - final.white;
    return {
      move: pv[0],
      pv,
      score: lead,
      winrate: lead > 0 ? 1 : 0,
      visits: 0,
    };
  }
  const [turn] = await search(
    query(p.size, p.moves, {
      turns: [p.moves.length],
      visits: 80,
      rules: p,
    }),
  );
  if (turn.turnNumber !== p.moves.length || !turn.moveInfos.length)
    throw new Error("Missing branch");
  const { score: lead, winrate, visits, lines } = reading(turn, p.size);
  let current = p;
  for (const move of lines[0].pv.slice(0, 8 - pv.length)) {
    const after = play(current, move);
    if (!after) break;
    current = after;
    pv.push(move);
  }
  return { move: pv[0], pv, score: lead, winrate, visits };
}

function describe(root: Position, line: Line, forced: number[]) {
  let p = root;
  const moves = line.pv.map((m, i) => {
    const after = play(p, m)!;
    const captured = p.board.flatMap((s, j) =>
      s && !after.board[j] ? [vertex(j, p.size)] : [],
    );
    const facts = i < forced.length ? moveFacts(p, m) : undefined;
    const move = {
      ...(facts ? { facts } : {}),
      color: p.turn === 1 ? "Black" : "White",
      move: vertex(m, p.size),
      forced: i < forced.length,
      ...(captured.length ? { captured } : {}),
    };
    p = after;
    return move;
  });
  return {
    moves,
    black_lead_points: +line.score.toFixed(1),
    playouts: line.visits,
  };
}

export function discussion(
  root: Position,
  question: string,
  recommended: number,
  played: number | undefined,
  selected: number[],
  search: Search,
  /** The lines already on the player's screen. A question about one of them is
   * answered with that same line, so the reply never changes between the hint
   * and "Best reply?". */
  known: Line[] = [],
) {
  const name = (m: number) => vertex(m, root.size);
  const mentioned = (question.match(/\b[a-z]\d+\b/gi) ?? []).map((v) =>
    coord(root, v),
  );
  if (mentioned.some(Number.isNaN))
    throw new RangeError("That point is outside this board.");
  const threatened = root.board.flatMap((s, i) => {
    if (!s) return [];
    const { stones, liberties } = group(root, i);
    return liberties.length === 1 && stones[0] === Math.min(...stones)
      ? [{ stones: stones.map(name), last_liberty: name(liberties[0]) }]
      : [];
  });
  const context = {
    ...layout(root),
    tactics: boardFacts(root),
    recommended_move_facts: moveFacts(root, recommended),
    threatened,
    recommended: name(recommended),
    played: played === undefined ? undefined : name(played),
    selected_line: selected.map(name),
    question,
  };
  let result: Omit<Comparison, "text"> | undefined;
  let evidence: unknown;
  let searching = false;
  async function check({
    moves,
    compare,
  }: {
    moves?: string[];
    compare?: string[];
  }) {
    if (evidence) return evidence;
    if (searching) return { error: "One comparison at a time." };
    if (!Array.isArray(moves) || !moves.length || moves.length > 5)
      return { error: "Name 1 to 5 moves." };
    const trial = moves.map((v) => coord(root, v));
    const against =
      trial[0] === recommended && played !== undefined && played !== recommended
        ? played
        : recommended;
    if (Array.isArray(compare) && compare.length > 5)
      return { error: "Compare up to five moves." };
    const other =
      Array.isArray(compare) && compare.length
        ? compare.map((v) => coord(root, v))
        : [against];
    if (!extend(root, trial) || !extend(root, other))
      return { error: "Illegal moves. Check liberties and occupied points." };
    if (
      mentioned.some(
        (i) => !root.board[i] && !trial.includes(i) && !other.includes(i),
      )
    )
      return {
        error:
          "Include the requested point. Do not silently substitute another move.",
      };
    searching = true;
    const forced = trial.join() === other.join() ? [trial] : [trial, other];
    const lines = await Promise.all(
      forced.map((seq) => {
        const seen = known.find(
          ({ pv }) => pv.length > seq.length && seq.every((m, i) => m === pv[i]),
        );
        return seen && extend(root, seen.pv.slice(0, 8))
          ? { ...seen, pv: seen.pv.slice(0, 8) }
          : searchLine(root, seq, search);
      }),
    );
    result = { lines, forced };
    evidence = {
      // The reply may name the stone being saved even if neither line captures it.
      ...layout(root),
      branches: lines.map((l, i) => describe(root, l, forced[i])),
      difference_points: lines[1]
        ? +Math.abs(lines[0].score - lines[1].score).toFixed(1)
        : undefined,
    };
    return evidence;
  }
  return { context, check, answer: () => result };
}

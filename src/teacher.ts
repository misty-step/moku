import { group, neighbors, play, score } from "./go";
import type { Color, Position } from "./types";

type Chain = ReturnType<typeof group> & { color: Color };
type Advice = { move: number; reason: string };

function chains(p: Position) {
  const at: (Chain | undefined)[] = [];
  p.board.forEach((stone, i) => {
    if (!stone || at[i]) return;
    const chain = { ...group(p, i), color: stone };
    for (const j of chain.stones) at[j] = chain;
  });
  return at;
}

// A short ladder reader. Force the threatened chain down to one liberty,
// then consider every escape AND captures of the surrounding stones.
// A proof of capture requires a win against all replies. A search cutoff
// is not proof; deeper reading is reserved for stronger opponents.
function trapped(
  p: Position,
  target: number,
  depth: number,
  budget: { left: number },
): boolean {
  const owner = p.board[target];
  if (!owner) return true;
  if (depth <= 0 || --budget.left < 0) return false;
  const chain = group(p, target);
  const attack = owner !== p.turn;
  if (chain.liberties.length > (attack ? 2 : 1)) return false;
  const attempts = new Set(chain.liberties);
  if (!attack) {
    const seen = new Set<number>();
    for (const stone of chain.stones) {
      for (const n of neighbors(p.size, stone)) {
        if (p.board[n] !== p.turn && p.board[n] && !seen.has(n)) {
          const enemy = group(p, n);
          for (const j of enemy.stones) seen.add(j);
          if (enemy.liberties.length === 1) attempts.add(enemy.liberties[0]);
        }
      }
    }
  }
  for (const move of attempts) {
    const q = play(p, move);
    if (q && trapped(q, target, depth - 1, budget) === attack) return attack;
  }
  return !attack;
}

function shape(p: Position, move: number) {
  const { size } = p;
  const x = move % size;
  const y = Math.floor(move / size);
  const edgeX = Math.min(x, size - x - 1);
  const edgeY = Math.min(y, size - y - 1);
  const edge = Math.min(edgeX, edgeY);
  let distance = Infinity;
  let support = false;
  p.board.forEach((stone, i) => {
    if (!stone) return;
    const d = (x - (i % size)) ** 2 + (y - Math.floor(i / size)) ** 2;
    distance = Math.min(distance, d);
    if (stone === p.turn && (d === 2 || d === 4 || d === 5)) support = true;
  });
  const line = size === 9 ? 2 : 3;
  const corner = edgeX === line && edgeY === line;
  const openness = Math.min(distance / 3, 5);
  const influence = corner
    ? 3
    : edge === line
      ? 1.8
      : edge > 1
        ? 1
        : edge === 1
          ? -0.5
          : -1.5;
  return { value: openness + influence + Number(support), support, corner };
}

/** Small-board teaching engine: prioritize immediate life and death,
 * then shape, connection, space and reading ahead. Strength adjusts both
 * reading depth and choice precision, without changing game rules. */
export function advise(p: Position, level = 0.55): Advice {
  const { turn, size, board } = p;
  const area = score(p);
  if (p.passes >= 2) return { move: -1, reason: "Two passes ended this game." };
  // Only agree to count once every empty point belongs to one side.
  const settled = board.every((stone, i) => stone || area.territory[i]);
  if (p.passes && settled && (area.black > area.white ? 1 : 2) === turn) {
    return {
      move: -1,
      reason: "The other side passed. You’re ahead on area, so pass to finish.",
    };
  }
  const at = chains(p);
  const strength = Math.max(0, Math.min(1, level));
  const depth = 1 + 2 * Math.floor(strength * 6);
  const budget = { left: 100 + Math.round(500 * strength) };
  let best: Advice = {
    move: -1,
    reason: "There’s no clear gain left. Pass to offer a count.",
  };
  // Even a quiet, safe point on the edge is worth one point of area.
  const minimum = -2;
  let highest = minimum;
  const seed = p.moves.reduce((s, j) => Math.imul(s ^ (j + 2), 16777619), 17);
  const opening = !board.includes(turn);

  board.forEach((stone, move) => {
    if (stone) return;
    const adjacent = new Set<Chain>();
    for (const n of neighbors(size, move)) {
      const chain = at[n];
      if (chain) adjacent.add(chain);
    }
    const friends = [...adjacent].filter((c) => c.color === turn);
    const foes = [...adjacent].filter((c) => c.color !== turn);
    const saves = friends.filter((c) => c.liberties.length === 1);
    const takes = foes.filter((c) => c.liberties.length === 1);
    const urgent = saves.length || takes.length;
    // Do not fill eyes or play inside already enclosed points.
    if (!urgent && !opening && area.territory[move]) return;
    const q = play(p, move);
    if (!q) return;
    const own = group(q, move);
    const taken = takes.reduce((sum, c) => sum + c.stones.length, 0);
    if (own.liberties.length === 1) {
      const recapture = play(q, own.liberties[0]);
      if (recapture && own.stones.length >= taken) return;
    }

    const saved = saves.reduce((sum, c) => sum + c.stones.length, 0);
    const space = shape(p, move);
    let value = space.value;
    let reason = space.corner
      ? "Claim a corner. Two edges help you surround space."
      : space.support
        ? "Reach out while staying close enough to connect."
        : "Take open space before the other side can settle there.";
    if (foes.length >= 2) {
      value += 3;
      reason = "Cut between these groups so they can’t share liberties.";
    }
    if (friends.length >= 2) {
      value += 3;
      reason = "Join your groups so they can share liberties.";
    }
    if (own.liberties.length === 2) {
      value -= 1;
      if (depth > 1 && trapped(q, move, depth, budget))
        value -= 12 * Math.sqrt(own.stones.length);
    }

    for (const foe of foes) {
      if (
        foe.liberties.length !== 2 ||
        group(q, foe.stones[0]).liberties.length !== 1
      )
        continue;
      value += 4 + Math.sqrt(foe.stones.length);
      reason =
        "Leave just one liberty. Your opponent must answer or risk capture.";
      if (depth > 1 && trapped(q, foe.stones[0], depth - 1, budget)) {
        value += 7 * Math.sqrt(foe.stones.length);
        reason = "Reduce this group to one liberty and keep chasing it.";
      }
    }
    if (saved && own.liberties.length > 1) {
      value += 12 * Math.sqrt(saved);
      reason =
        saved === 1
          ? "Save this stone. It has only one liberty left."
          : "Save your stones. This group has only one liberty left.";
    }
    if (taken) {
      value += 16 * Math.sqrt(taken);
      reason =
        "Close the last liberty to capture " +
        (taken === 1 ? "one stone." : taken + " stones.");
    }
    // A repeatable choice on review. At low levels, ordinary shape moves
    // vary more, while obvious captures still outrank a quiet extension.
    const jitter = Math.sin(seed + move * 319.71) * 43758.5453;
    if (value > minimum)
      value += (jitter - Math.floor(jitter)) * (0.25 + 8 * (1 - strength) ** 2);
    if (value > highest) {
      highest = value;
      best = { move, reason };
    }
  });
  return best;
}

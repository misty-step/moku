import { group } from "./go";
import type { Game, Position } from "./types";

// Ownership is KataGo's expectation in [-1,1], positive for Black. Use one
// vote per connected chain: clearly the opponent's is dead, clearly its own
// is alive, and anything between is unsettled. Unsettled stones stay on the
// board, but the players are told Moku can't call them.
export function readChains(p: Position, ownership: number[]) {
  if (
    !Array.isArray(ownership) ||
    ownership.length !== p.board.length ||
    !ownership.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)
  )
    throw new Error("Missing ownership");
  const seen = new Set<number>();
  const dead: number[] = [];
  const unsure: number[] = [];
  p.board.forEach((stone, i) => {
    if (!stone || seen.has(i)) return;
    const { stones } = group(p, i);
    stones.forEach((j) => seen.add(j));
    const average =
      stones.reduce((sum, j) => sum + ownership[j], 0) / stones.length;
    const own = stone === 1 ? average : -average;
    if (own < -0.5) dead.push(...stones);
    else if (own < 0.5) unsure.push(...stones);
  });
  return { dead, unsure };
}

export function toggleGroup(p: Position, dead: number[], i: number) {
  const { stones } = group(p, i);
  return dead.includes(i)
    ? dead.filter((j) => !stones.includes(j))
    : dead.concat(stones);
}

// undefined: awaiting engine, null: manual, array (even empty): Moku's count.
export type Proposal = number[] | null | undefined;

/** Stones whose fate the players have changed from Moku's count. */
export const disputed = (dead: number[], proposal: Proposal) =>
  proposal
    ? [
        ...dead.filter((i) => !proposal.includes(i)),
        ...proposal.filter((i) => !dead.includes(i)),
      ]
    : [];

export function accept(g: Game, dead: number[], proposal: Proposal): Game {
  // On a shared board the two people have the final say, not KataGo.
  if (
    !g.scoring ||
    proposal === undefined ||
    (g.mode !== "local" && disputed(dead, proposal).length)
  )
    return g;
  return { ...g, scoring: undefined, dead, updated: Date.now() };
}

// Two passes change neither board, player to move nor superko history.
// Retract just the pair so the record can be replayed by the normal rules.
export function resume(g: Game): Game {
  if (!g.scoring) return g;
  const moves = g.pos.moves.slice(0, -2);
  return {
    ...g,
    scoring: undefined,
    updated: Date.now(),
    pos: { ...g.pos, moves, passes: 0 },
    moments: g.moments?.filter((m) => m.ply < moves.length),
  };
}

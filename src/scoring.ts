import { group } from "./go";
import type { Game, Position } from "./types";

// Ownership is KataGo's expectation in [-1,1], positive for Black. Use
// one vote per connected chain. Uncertain stones stay on the board.
export function suggestedDead(p: Position, ownership: number[]): number[] {
  if (
    !Array.isArray(ownership) ||
    ownership.length !== p.board.length ||
    !ownership.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)
  )
    throw new Error("Missing ownership");
  const seen = new Set<number>();
  const dead: number[] = [];
  p.board.forEach((stone, i) => {
    if (!stone || seen.has(i)) return;
    const { stones } = group(p, i);
    stones.forEach((j) => seen.add(j));
    const average =
      stones.reduce((sum, j) => sum + ownership[j], 0) / stones.length;
    if ((stone === 1 ? -average : average) > 0.5) dead.push(...stones);
  });
  return dead;
}

export function toggleGroup(p: Position, dead: number[], i: number) {
  const { stones } = group(p, i);
  return dead.includes(i)
    ? dead.filter((j) => !stones.includes(j))
    : dead.concat(stones);
}

// undefined: awaiting engine, null: manual, array (even empty): Moku's count.
export type Proposal = number[] | null | undefined;
export function agreed(dead: number[], proposal: Proposal) {
  return (
    proposal === null ||
    (proposal !== undefined &&
      dead.length === proposal.length &&
      dead.every((i) => proposal.includes(i)))
  );
}

export function accept(g: Game, dead: number[], proposal: Proposal): Game {
  // On a shared board the two people have the final say, not KataGo.
  if (
    !g.scoring ||
    proposal === undefined ||
    (g.mode !== "local" && !agreed(dead, proposal))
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

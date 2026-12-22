import type { Cell, Color, Position, Size } from "./types";

export const komi = 6.5;

export function initial(size: Size): Position {
  const board: Cell[] = Array(size * size).fill(0);
  return {
    size,
    board,
    turn: 1,
    captures: [0, 0],
    moves: [],
    hashes: [board.join("")],
    passes: 0,
  };
}

// Adjacencies only depend on grid size, not the position being explored.
const grids = new Map<number, number[][]>();
export function neighbors(size: Size, i: number): readonly number[] {
  let grid = grids.get(size);
  if (!grid) {
    grid = Array.from({ length: size * size }, (_, j) => {
      const row = [];
      if (j % size) row.push(j - 1);
      if (j % size < size - 1) row.push(j + 1);
      if (j >= size) row.push(j - size);
      if (j < size * (size - 1)) row.push(j + size);
      return row;
    });
    grids.set(size, grid);
  }
  return grid[i] ?? [];
}

export function group(p: Position, index: number) {
  const { board, size } = p;
  const color = board[index];
  if (!color) return { stones: [] as number[], liberties: [] as number[] };
  const stones = new Set([index]);
  const liberties = new Set<number>();
  for (const point of stones) {
    for (const n of neighbors(size, point)) {
      if (board[n] === color) stones.add(n);
      if (board[n] === 0) liberties.add(n);
    }
  }
  return { stones: [...stones], liberties: [...liberties] };
}

/** Area rules. Passing is always legal before the second pass; placement
 * must leave a liberty after captures and cannot repeat any board. */
export function play(p: Position, i: number): Position | null {
  if (p.passes >= 2 || !Number.isInteger(i) || (i !== -1 && p.board[i] !== 0))
    return null;
  const nextColor: Color = p.turn === 1 ? 2 : 1;
  const next = { ...p, turn: nextColor, moves: [...p.moves, i], passes: 0 };
  if (i === -1) return { ...next, passes: p.passes + 1 };
  next.board = p.board.slice();
  next.board[i] = p.turn;
  let removed = 0;
  for (const n of neighbors(p.size, i)) {
    if (next.board[n] !== nextColor) continue;
    const enemy = group(next, n);
    if (enemy.liberties.length) continue;
    for (const j of enemy.stones) next.board[j] = 0;
    removed += enemy.stones.length;
  }
  if (!removed && !group(next, i).liberties.length) return null;
  const hash = next.board.join("");
  if (p.hashes.includes(hash)) return null;
  next.hashes = [...p.hashes, hash];
  next.captures = [...p.captures];
  next.captures[p.turn - 1] += removed;
  return next;
}

/** Why a stone can't go on an empty point: it would have no liberties, or it
 * would bring back an earlier board (ko). */
export const refusal = (p: Position, i: number) =>
  play({ ...p, hashes: [] }, i) ? "ko" : "liberties";

export function replay(size: Size, moves: number[]): Position {
  let position = initial(size);
  for (const i of moves) {
    const next = play(position, i);
    if (!next) throw new RangeError("Illegal move in game record");
    position = next;
  }
  return position;
}

/** Stones plus empty regions bounded by one color. Remove agreed chains on a copy. */
export function score(p: Position, dead: number[] = []) {
  if (dead.length) {
    const board = p.board.slice();
    for (const i of dead) board[i] = 0;
    p = { ...p, board };
  }
  const territory: Cell[] = Array(p.board.length).fill(0);
  const visited = new Set<number>();
  const area = [0, 0, komi];
  p.board.forEach((stone, i) => {
    if (stone) {
      area[stone]++;
      return;
    }
    if (visited.has(i)) return;
    const region = new Set([i]);
    let border = 0;
    for (const point of region) {
      visited.add(point);
      for (const n of neighbors(p.size, point)) {
        if (!p.board[n]) region.add(n);
        else border |= p.board[n];
      }
    }
    if (border === 1 || border === 2) {
      for (const point of region) territory[point] = border;
      area[border] += region.size;
    }
  });
  return { black: area[1], white: area[2], territory };
}

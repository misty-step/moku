import test from "node:test";
import assert from "node:assert/strict";
import { group, initial, play, replay, score } from "../src/go";
import { advise } from "../src/teacher";
import { goHistory } from "./go-history";

test("Tear: legal histories preserve stone accounting, liberties, passes and replay", () => {
  goHistory();
});

test("placement rejects malformed, occupied and suicidal choices without altering the board", () => {
  const p = replay(9, [9, 50, 1]);
  for (const i of [-2, 0, 1, 81, 0.1, NaN, Infinity])
    assert.equal(play(p, i), null);
  assert.deepEqual(p, replay(9, [9, 50, 1]));
  assert.deepEqual(group(p, 0), { stones: [], liberties: [] });
});

test("adjacent stones share liberties, getting captured together", () => {
  const p = replay(9, [9, 0, 10, 1]);
  assert.deepEqual(group(p, 0), { stones: [0, 1], liberties: [2] });
  const q = play(p, 2)!;
  assert.deepEqual(q.board.slice(0, 3), [0, 0, 1]);
  assert.deepEqual(q.captures, [2, 0]);
  assert.deepEqual(p.captures, [0, 0]);
  assert.equal(advise(p).move, 2);
  assert.equal(advise(replay(9, [9, 0, 10, 1, 80])).move, 2);
});

test("capture precedes suicide; positional superko blocks recapture, not a later ko fight", () => {
  const p = replay(9, [10, 11, 18, 21, 28, 29, 80, 19, 20]);
  assert.equal(group(p, 20).liberties[0], 19);
  assert.equal(p.board[19], 0);
  assert.equal(play(p, 19), null);
  const later = replay(9, [...p.moves, 76, 75, 19]);
  assert.equal(later.board[20], 0);
  assert.deepEqual(later.captures, [1, 1]);
});

test("area scoring labels only enclosed empties; two consecutive passes finish", () => {
  const p = replay(9, [1, 79, 9, 71, -1, -1]);
  const s = score(p);
  assert.equal(s.black, 3);
  assert.equal(s.white, 9.5);
  assert.equal(s.territory[0], 1);
  assert.equal(s.territory[80], 2);
  assert.equal(s.territory.filter(Boolean).length, 2);
  assert.equal(play(p, -1), null);
  assert.equal(play(p, 70), null);
  assert.throws(() => replay(9, [1, 1]), RangeError);
  assert.equal(score(initial(13)).white, 6.5);
  assert.equal(score(replay(19, [23])).black, 361);
});

test("Moku accepts a winning count only on a settled board, and plays on while points are open", () => {
  const walls = Array.from({ length: 9 }, (_, row) => [
    row * 9 + 2,
    row * 9 + 3,
  ]).flat();
  const settled = replay(9, [...walls, -1]);
  assert.equal(settled.turn, 2);
  assert(score(settled).white > score(settled).black);
  assert.equal(advise(settled).move, -1);
  // Ahead on komi alone is not a finished game.
  for (const level of [0.1, 0.55, 1]) {
    assert.notEqual(advise(replay(9, [-1]), level).move, -1);
    assert.notEqual(advise(replay(9, [20, 60, -1]), level).move, -1);
  }
  assert.notEqual(advise(replay(9, [20, 60, 21, -1])).move, -1);
});

test("Moku settles into two passes at all practice levels without illegal moves", () => {
  const records = new Set<string>();
  for (const level of [0.1, 0.55, 1]) {
    let p = initial(9);
    while (p.passes < 2 && p.moves.length < 162) {
      const advice = advise(p, level);
      assert(advice.reason);
      const next = play(p, advice.move);
      assert(next);
      p = next;
    }
    assert.equal(p.passes, 2);
    assert(p.moves.length >= 30);
    records.add(p.moves.join(","));
  }
  assert.equal(records.size, 3);
});

test("When behind on a settled board, Moku passes instead of filling territory", () => {
  const walls = Array.from({ length: 9 }, (_, row) => [
    row * 9 + 3,
    row * 9 + 2,
  ]).flat();
  const p = replay(9, [...walls, -1]);
  assert.equal(score(p).black, 54);
  assert.equal(score(p).white, 33.5);
  assert.equal(p.turn, 2);
  assert.equal(advise(p).move, -1);
});

test("A placement cancels a pass; review can branch from the earlier position", () => {
  const p = replay(13, [-1, 0, -1]);
  assert.equal(p.passes, 1);
  assert.equal(play(p, -1)?.passes, 2);
  assert.equal(play(p, 1)?.passes, 0);
  assert.deepEqual(p.moves, [-1, 0, -1]);
});

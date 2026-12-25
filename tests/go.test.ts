import test from "node:test";
import assert from "node:assert/strict";
import { group, initial, play, refusal, replay, score } from "../src/go";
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

test("A placement cancels a pass; review can branch from the earlier position", () => {
  const p = replay(13, [-1, 0, -1]);
  assert.equal(p.passes, 1);
  assert.equal(play(p, -1)?.passes, 2);
  assert.equal(play(p, 1)?.passes, 0);
  assert.deepEqual(p.moves, [-1, 0, -1]);
});

test("refusal distinguishes ended games, occupied points, invalid indices, liberties, ko and legal moves", () => {
  // Audit counterexample 4: ended games and occupied points are never "liberties".
  const ended = replay(9, [48, 32, -1, -1]);
  assert.equal(refusal(ended, 0), "ended");
  assert.equal(refusal(ended, -1), "ended");

  const opened = replay(9, [48]);
  assert.equal(refusal(opened, 48), "occupied");
  assert.equal(refusal(opened, 40), null);
  assert.equal(refusal(opened, -1), null);
  assert.equal(refusal(opened, -2), "invalid");
  assert.equal(refusal(opened, 81), "invalid");
  assert.equal(refusal(opened, 1.5), "invalid");

  // Suicide and positional superko keep their exact labels.
  const suicide = replay(9, [40, 9, 41, 1]);
  assert.equal(refusal(suicide, 0), "liberties");
  const ko = replay(9, [10, 11, 18, 21, 28, 29, 80, 19, 20]);
  assert.equal(refusal(ko, 19), "ko");
});

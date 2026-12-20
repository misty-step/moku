import assert from "node:assert/strict";
import test from "node:test";
import { play } from "../src/go";
import { placement } from "../src/placement";
import { opponent } from "../src/rank";
import { placementHistory } from "./placement-history";

test("Tear: placement adapts to the answers and scores exactly five", () => {
  placementHistory(process.env.PLACEMENT_REPLAY);
});

test("Every path includes both sizes, five different positions and three legal choices each", () => {
  const boards = new Set<string>();
  const grades = new Set<number>();
  for (let mask = 0; mask < 32; mask++) {
    const answers: number[] = [];
    const seen = new Set<string>();
    const sizes = new Set<number>();
    for (let i = 0; i < 5; i++) {
      const { pos, choices, best } = placement(answers);
      assert(pos);
      assert.equal(pos.turn, 1);
      assert.equal(new Set(choices).size, 3);
      assert(choices.includes(best));
      for (const choice of choices) assert(play(pos, choice));
      const key = pos.board.join("");
      seen.add(key);
      boards.add(key);
      sizes.add(pos.size);
      answers.push(mask & (1 << i) ? best : choices.find((c) => c !== best)!);
    }
    assert.equal(seen.size, 5);
    assert.deepEqual(sizes, new Set([9, 13]));
    grades.add(placement(answers).grade!);
  }
  assert.equal(boards.size, 15);
  assert.equal(grades.size, 6);
});

test("Rank and opponent climb from beginner to intermediate to strong", () => {
  const grades = ["AABAA", "BAACA", "BABAC"].map((path) => {
    const answers: number[] = [];
    for (const pick of path)
      answers.push(placement(answers).choices["ABC".indexOf(pick)]);
    return placement(answers).grade!;
  });
  assert.deepEqual(grades, [25, 15, 0]);
  assert.deepEqual(grades.map(opponent), [24, 14, -1]);
  assert.equal(placement([-1, -1, -1, -1, -1]).grade, 25);
  assert.throws(() => placement([Infinity]), RangeError);
  assert.throws(() => placement([-1, -1, -1, -1, -1, -1]), RangeError);
});

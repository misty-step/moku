import test from "node:test";
import assert from "node:assert/strict";
import { play, refusal, replay, group } from "../src/go";
import { ledger } from "../src/record";
import { fresh, fromGame, progress, exercises } from "../src/study";

test("starter captures work, and two eyes really do leave a living chain", () => {
  exercises.forEach((lesson, i) => {
    const end = play(lesson.start, lesson.targets[0])!;
    assert(end);
    if (i === 2) {
      assert.deepEqual(group(end, 0).liberties.sort(), [1, 3]);
      for (const eye of [1, 3]) assert.equal(play(end, eye), null);
    } else assert.equal(end.captures[0], [1, 2, 0, 0, 1][i]);
  });
  const [, , , corner, ko] = exercises;
  assert.equal(corner.targets.length, 16);
  assert(!corner.targets.includes(40), "The middle is not a corner");
  assert.equal(refusal(play(ko.start, ko.targets[0])!, 40), "ko");
});
test("practice reconstructs a missed capture from a real game", () => {
  const game = { ...fresh("local", 9), pos: replay(9, [9, 0, 2, 7, -1, -1]) };
  const problem = fromGame(game)!;
  assert.deepEqual(problem.targets, [1]);
  assert.deepEqual(problem.start.moves, [9, 0]);
  assert.equal(play(problem.start, 1)!.captures[0], 1);
});
test("short games do not rank; a win raises your rank and a loss lowers it", () => {
  const game = fresh("solo", 9);
  const base = progress([{ ...game, pos: replay(9, [-1, -1]) }]);
  assert.equal(base.games, 0);
  const win = {
    ...game,
    pos: replay(
      9,
      [
        18, 80, 19, 79, 20, 78, 21, 77, 22, 76, 23, 75, 24, 74, 25, 73, 26, -1,
        -1,
      ],
    ),
  };
  const loss = { ...win, resigned: 1 as const };
  // Lower grades are stronger: 25 kyu is the starting point.
  assert(progress([win]).grade < base.grade);
  assert(progress([loss]).grade > base.grade);
  // The record behind the rank is kept alongside it.
  const record = progress([win, loss, { ...loss, id: "third" }]);
  assert.deepEqual([record.games, record.wins], [3, 1]);
  // Games with friends never move it.
  assert.equal(progress([{ ...win, mode: "local" }]).games, 0);
  // History is read oldest first, wherever it was played.
  const later = { ...loss, id: "later", updated: win.updated + 1 };
  assert.deepEqual(progress([later, win]), progress([win, later]));
  const seed = { grade: 12, updated: win.updated };
  const book = ledger([later, win], seed);
  assert.deepEqual(book.steps.get(win.id), { before: null, after: 21 });
  assert.deepEqual(book.steps.get(later.id), { before: 12, after: 14.4 });
  assert.deepEqual(progress([later, win], seed), {
    ...book.standing,
    wins: book.wins,
  });
  assert.equal(book.standing.games, 1);
  assert.equal(book.wins, 0);
});

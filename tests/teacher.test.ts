import test from "node:test";
import assert from "node:assert/strict";
import { overlay, voices, worthNoting } from "../src/teacher";
import { replay } from "../src/go";
import type { Read, Verdict } from "../src/types";

test("there are exactly three voices: Silent, Key moments and Coach", () => {
  assert.deepEqual(
    voices.map((x) => x.name),
    ["Silent", "Key moments", "Coach"],
  );
});

test("Moku has no stock lines: the browser holds no sentence about a move of its own", async () => {
  // What Moku says about a move comes from the coach or not at all.
  const teacher = await import("../src/teacher");
  assert.equal("remark" in teacher, false);
  const verdict = { loss: 2.5, drop: 0.07 } as Verdict;
  // The record still keeps the engine's costlier verdicts as moments.
  assert.equal(worthNoting(verdict), true);
  assert.equal(worthNoting({ loss: 0.8, drop: 0.02 } as Verdict), false);
});

test("the chosen line is drawn whole: its numbers win over other candidates' letters", () => {
  const at = (x: number, y: number) => y * 9 + x;
  const [a, b, c] = [at(5, 6), at(7, 3), at(7, 2)];
  const line = (move: number, pv: number[]) => ({
    move,
    pv,
    winrate: 0.5,
    score: 0,
    visits: 20,
  });
  const read: Read = {
    winrate: 0.5,
    score: 0,
    visits: 80,
    // Line A runs through the points where B and C would be played.
    lines: [
      line(a, [a, at(4, 7), b, at(6, 3), c]),
      line(b, [b, at(6, 3)]),
      line(c, [c, -1, at(4, 4)]),
    ],
  };
  const pos = replay(9, [at(4, 4), at(2, 2)])!;
  const first = overlay(read, 0, pos);
  assert.deepEqual([...first.marks], [[a, "A"]]);
  assert.deepEqual(
    [...first.path].map(([point, [order, colour]]) => [point, order, colour]),
    [
      [at(4, 7), 2, 2],
      [b, 3, 1],
      [at(6, 3), 4, 2],
      [c, 5, 1],
    ],
  );
  // Choosing B brings every letter back; its line is short and hides nothing.
  const second = overlay(read, 1, pos);
  assert.deepEqual(
    [...second.marks],
    [
      [a, "A"],
      [b, "B"],
      [c, "C"],
    ],
  );
  assert.deepEqual([...second.path.keys()], [at(6, 3)]);
  // A pass in a line and a stone already on the board take no number.
  assert.deepEqual([...overlay(read, 2, pos).path.keys()], []);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  overlay,
  point,
  pointIndex,
  stepOverlay,
  voices,
  worthNoting,
} from "../src/teacher";
import { replay } from "../src/go";
import type { Read, Verdict } from "../src/types";

test("Quiet and Silent are distinct from both paid voices", () => {
  assert.deepEqual(
    voices.map((x) => x.name),
    ["Silent", "Quiet", "Key moments", "Every move"],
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

test("pointIndex maps valid coordinates and rejects off-board strings", () => {
  assert.equal(pointIndex("E5", 9), 40);
  assert.equal(point(pointIndex("A9", 9)!, 9), "A9");
  assert.equal(point(pointIndex("J1", 9)!, 9), "J1");
  assert.equal(pointIndex("I5", 9), null);
  assert.equal(pointIndex("K5", 9), null);
  assert.equal(pointIndex("A10", 9), null);
  assert.equal(pointIndex("T19", 19), 18);
});

test("stepOverlay advances variation move-by-move with alternating Black/White stones and current marker", () => {
  const at = (x: number, y: number) => y * 9 + x;
  const [a, b, c] = [at(5, 6), at(7, 3), at(7, 2)];
  const read: Read = {
    winrate: 0.5,
    score: 0,
    visits: 80,
    lines: [
      {
        move: a,
        pv: [a, at(4, 7), b, at(6, 3)],
        winrate: 0.5,
        score: 0,
        visits: 40,
      },
      { move: b, pv: [b, at(6, 3)], winrate: 0.45, score: -1, visits: 20 },
      { move: c, pv: [c], winrate: 0.4, score: -2, visits: 10 },
    ],
  };
  // Black to move (2 stones already played).
  const pos = replay(9, [at(4, 4), at(2, 2)])!;

  // Step 0 shows candidate letters only, zero variation stones.
  const s0 = stepOverlay(read, 0, pos, 0);
  assert.equal(s0.line.size, 0);
  assert.deepEqual([...s0.marks], [
    [a, "A"],
    [b, "B"],
    [c, "C"],
  ]);

  // Step 1 places move 1 as a Black stone marked current, while B and C remain lettered.
  const s1 = stepOverlay(read, 0, pos, 1);
  assert.deepEqual([...s1.line], [[a, { num: 1, color: 1, current: true }]]);
  assert.deepEqual([...s1.marks], [
    [b, "B"],
    [c, "C"],
  ]);

  // Step 3 places Black 1, White 2, Black 3 (current), superseding candidate letter B.
  const s3 = stepOverlay(read, 0, pos, 3);
  assert.deepEqual([...s3.line], [
    [a, { num: 1, color: 1, current: false }],
    [at(4, 7), { num: 2, color: 2, current: false }],
    [b, { num: 3, color: 1, current: true }],
  ]);
  assert.deepEqual([...s3.marks], [[c, "C"]]);
});

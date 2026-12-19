import test from "node:test";
import assert from "node:assert/strict";
import { overlay, remark, voices, worthNoting } from "../src/teacher";
import { replay } from "../src/go";
import type { Read, Verdict } from "../src/types";

const v = (change: Partial<Verdict>): Verdict => ({
  ply: 6,
  played: 40,
  best: { move: 20, pv: [20, 21], winrate: 0.6, score: 3, visits: 20 },
  loss: 0,
  drop: 0,
  gap: 0,
  winrate: 0.6,
  score: 3,
  ...change,
});
const cases = [
  v({}),
  v({ loss: 0.8, drop: 0.02 }),
  v({ loss: 2.5, drop: 0.07 }),
  v({ loss: 7, drop: 0.2 }),
  v({ loss: 22, drop: 0.5 }),
  v({ loss: 3, drop: 0.3, winrate: 0.3 }),
  v({ loss: 9, played: -1 }),
  v({ gap: 6 }),
  v({ gap: 12 }),
];

test("there are exactly three voices: Silent, Key moments and Coach", () => {
  assert.deepEqual(
    voices.map((x) => x.name),
    ["Silent", "Key moments", "Coach"],
  );
});

test("Silent never speaks; a sound move draws no comment in any voice", () => {
  for (const c of cases) assert.equal(remark(c, "silent", 9, 1), null);
  for (const voice of ["key", "coach"] as const) {
    assert.equal(remark(cases[0], voice, 9, 1), null);
    assert.equal(remark(cases[1], voice, 9, 1), null);
  }
});

test("Key moments speaks only at turning points; Coach also teaches smaller ones", () => {
  const said = (voice: "key" | "coach") =>
    cases.map((c) => remark(c, voice, 9, 1) !== null);
  assert.deepEqual(said("key"), [
    false,
    false,
    false,
    true,
    true,
    true,
    true,
    false,
    true,
  ]);
  assert.deepEqual(said("coach"), [
    false,
    false,
    true,
    true,
    true,
    true,
    true,
    true,
    true,
  ]);
  assert.equal(worthNoting(cases[1]), false);
  assert.equal(worthNoting(cases[2]), true);
});

test("every sentence carries the engine's own move and number, never stock filler", () => {
  const lines = cases
    .map((c) => remark(c, "coach", 9, 1))
    .filter((x): x is string => !!x);
  assert.equal(new Set(lines).size, lines.length);
  for (const line of lines) {
    assert.match(line, /\b[A-HJ][1-9]\b/);
    assert.match(line, /\d|a point/);
    assert.doesNotMatch(line, /Your move|ring marks|Thinking/i);
  }
  assert.equal(
    remark(cases[3], "key", 9, 1),
    "E5 gave up about 7 points. I’d have played C7.",
  );
  assert.equal(
    remark(cases[5], "key", 9, 1),
    "E5 let the game slip: your chances fell from 60% to 30%. C7 kept them.",
  );
  assert.equal(
    remark(cases[6], "key", 9, 1),
    "Passing gave up about 9 points. C7 was still worth playing.",
  );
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

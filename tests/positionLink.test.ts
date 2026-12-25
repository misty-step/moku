import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import test from "node:test";
import { initial, play, refusal, replay } from "../src/go";
import { positionToken, readPosition, reviewStart } from "../src/positionLink";
import type { Game } from "../src/types";

test("one board travels with turn, last move, rules and optional choice, within 140 URL-safe characters", () => {
  for (const n of [9, 13, 19] as const) {
    for (const p of [
      initial(n),
      initial(n, { handicap: 9, komi: 0.5 }),
      replay(n, [0, -1, n * n - 1], { handicap: 2, komi: 7.5 }),
      replay(n, [n * n - 1, 0, -1]),
    ]) {
      const token = positionToken(p, 1, -1)!;
      assert.match(token, /^[a-zA-Z0-9_-]{1,140}$/);
      const decoded = readPosition(token)!;
      assert.equal(decoded.ply, p.moves.length);
      assert.equal(decoded.played, 1);
      assert.equal(decoded.best, -1);
      assert.equal(decoded.p.moves.at(-1), p.moves.at(-1));
      for (const field of [
        "turn",
        "size",
        "board",
        "passes",
        "handicap",
        "komi",
      ] as const)
        assert.deepEqual(decoded.p[field], p[field]);
      assert.equal(readPosition(positionToken(p, -1)!)!.best, undefined);
    }
  }
});

test("sharing omits history, identities and unrelated state", () => {
  const a = replay(9, [0, 8, 2, 6]);
  const b = {
    ...replay(9, [2, 8, 0, 6]),
    id: "personal",
    online: { me: 1 },
    comment: "private",
  };
  assert.equal(positionToken(a, 40), positionToken(b, 40));
  assert.deepEqual(readPosition(positionToken(b, 40)!)!.p.moves, [6]);
});

test("one-ply legality, ko, suicide and captures match the original game", () => {
  for (const p of [
    replay(9, [10, 11, 18, 21, 28, 29, 80, 19, 20]),
    replay(9, [0, 9, 1, 10, 3, 72, 11, 63, 12, 2, 0, -1]), // delayed ko
    replay(9, [9, 0, 10, 1]),
    replay(9, [40, 9, 41, 1]),
    replay(9, [1, 80, -1]),
  ]) {
    const shared = readPosition(positionToken(p, -1)!)!.p;
    for (let i = -1; i < 81; i++) {
      assert.equal(refusal(shared, i), refusal(p, i));
      assert.deepEqual(play(shared, i)?.board, play(p, i)?.board);
    }
  }
});

test("malformed, damaged, oversized and illegal payloads cannot open a comparison", () => {
  const p = replay(9, [0, 1]);
  const valid = positionToken(p, 2, 3)!;
  for (const token of [
    "",
    "=",
    "\u2603",
    "!",
    "a".repeat(141),
    valid.slice(0, -1),
    valid + "x",
    "X" + valid.slice(1),
  ])
    assert.equal(readPosition(token), null);
  for (const i of [1, -2, 81, 1.5, NaN]) {
    assert.equal(positionToken(p, i), null);
    assert.equal(readPosition(positionToken(p, 2, i)!)?.best, undefined);
  }
  assert.equal(positionToken(replay(9, [-1, -1]), -1), null);
  // Even well-formed bytes with a fresh checksum need rule validation.
  for (const [index, value] of [
    [0, 2],
    [1, 15],
    [2, 2],
    [3, 1],
    [4, 2],
    [8, 60],
    [10, 2],
    [12, 90],
  ]) {
    const bytes = Buffer.from(valid, "base64url");
    bytes[index] = value;
    bytes[bytes.length - 1] = bytes
      .subarray(0, -1)
      .reduce((s: number, b: number) => (s * 31 + b) & 255, 0);
    assert.equal(readPosition(bytes.toString("base64url")), null);
  }
});

test("review opens before the largest mistake, falling back to the last stone before counting", () => {
  const g: Game = {
    id: "test",
    mode: "solo",
    updated: 0,
    pos: replay(9, [0, 1, 2, 3, -1, -1]),
  };
  assert.equal(reviewStart(g), 3);
  g.moments = [
    { ply: 0, best: 2, loss: 3, drop: 0 },
    { ply: 2, best: 40, loss: 7, drop: 0 },
  ];
  assert.equal(reviewStart(g), 2);
  assert.equal(g.moments[0].ply, 0);
});

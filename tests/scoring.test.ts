import test from "node:test";
import assert from "node:assert/strict";
import { clean } from "../src/accounts";
import { replay, score } from "../src/go";
import { habitSummary } from "../src/habits";
import { query } from "../src/kata";
import { outcome, unpack } from "../src/record";
import { accept, resume, suggestedDead, toggleGroup } from "../src/scoring";
import { counted, finished, won } from "../src/study";
import type { Game } from "../src/types";
import { scoringHistory } from "./scoring-history";

test("Tear: agreement, toggling both ends of chains, resume and reset", () => {
  scoringHistory();
});

for (const size of [9, 13, 19] as const)
  test(
    size +
      " lines: one dead White stone no longer spoils the corner; shared liberties stay neutral",
    () => {
      const pos = replay(size, [
        2,
        0,
        size + 1,
        size * size - 1,
        size * 2,
        -1,
        -1,
      ]);
      const before = structuredClone(pos);
      assert.equal(score(pos).black, 3);
      const s = score(pos, [0]);
      assert.equal(s.black, 6);
      assert.equal(s.white, 7.5);
      assert.equal(s.territory[0], 1);
      assert.equal(s.territory[1], 1);
      assert.equal(s.territory[size], 1);
      assert.equal(s.territory[size + 2], 0);
      assert.equal(s.territory.filter(Boolean).length, 3);
      assert.deepEqual(pos, before);
    },
  );

test("ownership votes on whole chains in Black's perspective; absent or partial data cannot pass for a reading", () => {
  const p = replay(9, [1, 79, 2, 70, -1, -1]);
  assert(
    query(9, [], { turns: [0], visits: 80, ownership: true }).includeOwnership,
  );
  const map = Array(81).fill(0);
  map[1] = -0.9;
  map[2] = -0.3;
  map[79] = 0.1;
  assert.deepEqual(suggestedDead(p, map), [1, 2]);
  assert.deepEqual(toggleGroup(p, [1, 2], 2), []);
  for (const bad of [[], [NaN, ...map.slice(1)], [2, ...map.slice(1)]])
    assert.throws(() => suggestedDead(p, bad));
});

test("a pending game has no outcome or rank; agreed result survives sync, original stones survive resume", () => {
  const pos = replay(
    9,
    [
      2, 5, 11, 14, 20, 23, 29, 32, 38, 41, 47, 50, 56, 59, 65, 68, 74, 77, 3,
      9, -1, -1,
    ],
  );
  const g: Game = { id: "score", pos, updated: 1, mode: "solo", scoring: true };
  const pending = unpack(clean(g)!)!;
  assert.equal(outcome(pending), null);
  assert.equal(counted(pending), false);
  assert.equal(habitSummary(pending), "");
  assert(!finished(accept(g, [5], [9])));
  const accepted = unpack(clean(accept(g, [9], [9]))!)!;
  assert(counted(accepted));
  assert(!won(accepted));
  assert.equal(outcome(accepted)?.margin, 14.5);
  assert.equal(accepted.pos.board[9], 2);
  const resumed = resume(g);
  assert.deepEqual(resumed.pos, replay(9, pos.moves.slice(0, -2)));
  assert(
    finished({ ...g, scoring: undefined }),
    "old final records stay final",
  );
  assert.equal(clean({ ...g, mode: "live" })?.scoring, undefined);
});

import assert from "node:assert/strict";
import test from "node:test";
import { clean, games, store } from "../src/accounts";
import { replay } from "../src/go";
import {
  checkedMove,
  moveChecks,
  skillMap,
  type PuzzleStart,
} from "../src/skills";
import type { Game, MoveCheck, Verdict } from "../src/types";
import { d1 } from "./d1";

function game(id: string, moves = [40, 1, 0]): Game {
  return { id, mode: "solo", pos: replay(9, moves), resigned: 2, updated: 1 };
}
const map = (...games: Game[]) => skillMap(games, new Set(), []);
const moves = Array.from({ length: 20 }, (_, i) => i + 9);
function reviewed(id: string, steady = true) {
  const g = game(id, moves);
  g.checks = moves.flatMap((move, ply): MoveCheck[] =>
    ply % 2 ? [] : [[ply, move, steady]],
  );
  return g;
}

test("blank, shared, unfinished, pending and unattributed positions are never evidence", () => {
  const g = reviewed("g");
  for (const all of [
    [],
    [{ ...g, resigned: undefined }],
    [{ ...g, mode: "local" as const }],
    [{ ...g, mode: "live" as const }],
    [
      {
        ...g,
        pos: replay(9, [...moves, -1, -1]),
        resigned: undefined,
        scoring: true as const,
      },
    ],
  ]) {
    for (const a of map(...all)) {
      assert.equal(a.score, null);
      assert.equal(a.total, 0);
      assert.equal(a.gamesNeeded, a.source === "puzzle" ? 0 : 3);
      assert.equal(a.needed, a.source === "puzzle" ? 5 : 10);
    }
  }
});

test("ten checks alone or three game IDs alone cannot unlock a score", () => {
  const a = reviewed("a"),
    b = reviewed("b"),
    c = reviewed("c");
  for (const index of [3, 4]) {
    const short = map(a, b, b)[index];
    assert.equal(short.score, null);
    assert.equal(short.total, 10);
    assert.equal(short.gamesNeeded, 1);
    const thin = map(
      ...[a, b, c].map((g) => ({
        ...g,
        checks: g.checks!.filter((_, i) => i % 5 < 3),
      })),
    )[index];
    assert.equal(thin.games, 3);
    assert.equal(thin.needed, 1);
    assert.equal(thin.score, null);
  }
  const partial = map(a, b, { ...c, checks: c.checks!.slice(0, 1) });
  assert.equal(partial[4].score, 5);
  assert.equal(partial[3].score, null);
});

test("no marks is not a review, and a highlight reel cannot provide a denominator", () => {
  for (const moments of [
    undefined,
    [],
    [{ ply: 0, best: 2, drop: 0.5, loss: 9 }],
  ]) {
    const all = map(
      ...["a", "b", "c"].map((id) => ({ ...game(id, moves), moments })),
    );
    for (const a of all.slice(3)) assert.equal(a.total, 0);
  }
});

test("replacing any marked move by a steady move strictly increases only its own phase", () => {
  const all = ["a", "b", "c"].map((id) => reviewed(id, false));
  const scores = () => map(...all).map((a) => a.score);
  assert.deepEqual(scores().slice(3), [0, 0]);
  for (const g of all)
    for (const check of g.checks!) {
      const old = scores();
      check[2] = true;
      const next = scores();
      const phase = check[0] < 10 ? 4 : 3;
      assert(next[phase]! > old[phase]! && next[phase]! <= 5);
      old[phase] = next[phase];
      assert.deepEqual(next, old);
    }
  assert.deepEqual(scores().slice(3), [5, 5]);
});

test("real contact replay distinguishes self-atari, space, captures, passes and player colour", () => {
  // Black plays into the corner next to White at 1. Playing 10 instead leaves room.
  const all = Array.from({ length: 10 }, (_, i) => game(String(i)));
  for (let i = 0; i <= 10; i++) {
    const a = map(...all)[0];
    assert.equal(a.total, 10);
    assert.equal(a.hits, i);
    assert.equal(a.score, i / 2);
    if (i < 10) all[i] = game(String(i), [40, 1, 10]);
  }
  assert.equal(map(game("take", [1, 0, 9, -1, -1]))[0].total, 0);
  const white = { ...game("w", [1, 0]), side: 2 as const };
  const online = {
    ...white,
    mode: "live" as const,
    online: { me: 2 as const, joined: true, deadline: null },
  };
  for (const g of [white, online]) {
    assert.equal(map(g)[0].total, 1);
    assert.equal(map(g)[0].hits, 0);
  }
});

test("only the actual KataGo comparison for this move counts, at either mark threshold", () => {
  const g = game("a");
  for (const [loss, drop, steady] of [
    [1.99, 0.059, true],
    [2, 0, false],
    [0, 0.06, false],
  ] as const) {
    const v = { ply: 2, played: 0, loss, drop } as Verdict;
    assert.deepEqual(checkedMove(g, v), [[2, 0, steady]]);
    assert.equal(checkedMove(g, { ...v, played: 3 }), undefined);
    assert.equal(checkedMove(g, { ...v, drop: NaN }), undefined);
  }
});

test("account round trip retains valid comparisons once and respects White starting with handicap", async () => {
  const pos = replay(9, [40, 1, 0], { handicap: 2 });
  const g: Game = {
    ...game("a"),
    pos,
    side: 2,
    checks: [
      [0, 40, true],
      [0, 40, true],
      [1, 1, false],
      [2, 7, true],
      [2, 0, false],
      [4, 3, true],
    ],
  };
  const valid = [
    [0, 40, true],
    [2, 0, false],
  ];
  assert.deepEqual(moveChecks(g), valid);
  assert.deepEqual(clean(g)?.checks, valid);
  const db = d1();
  await store(db, "alice", [g]);
  const [stored] = await games(db, "alice");
  assert.deepEqual(stored.checks, valid);
  assert.equal(map({ ...stored, pos })[4].total, 2);
});

test("only unique completed puzzles with a known first try count, independently by theme", () => {
  const ids = ["a", "b", "c", "d", "e"];
  const solved = new Set([...ids, "legacy"]);
  for (const [theme, index] of [
    ["atari-capture", 1],
    ["life-and-death", 2],
  ] as const) {
    const starts: PuzzleStart[] = ids.map((id) => ({
      id,
      theme,
      first: false,
    }));
    const partial = skillMap([], solved, [
      ...starts.slice(1),
      starts[1],
      { theme, id: "unfinished", first: true },
    ])[index];
    assert.equal(partial.score, null);
    assert.equal(partial.total, 4);
    assert.equal(partial.needed, 1);
    for (let i = 0; i <= 5; i++) {
      const axes = skillMap([], solved, starts);
      assert.equal(axes[index].score, i);
      assert(axes.every((a, n) => n === index || a.score === null));
      if (i < 5) starts[i].first = true;
    }
  }
});

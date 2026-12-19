import test from "node:test";
import assert from "node:assert/strict";
import {
  choose,
  point,
  profile,
  query,
  reading,
  verdict,
  vertex,
  type KataMove,
  type KataTurn,
} from "../src/kata";

const info = (
  move: string,
  order: number,
  scoreLead: number,
  winrate = 0.5,
  visits = 8,
): KataMove => ({ move, order, visits, winrate, scoreLead, pv: [move, "E5"] });
function turn(moves: KataMove[], human?: Record<string, number>): KataTurn {
  const policy = Array(82).fill(0);
  for (const [v, p] of Object.entries(human ?? {})) policy[point(v, 9)] = p;
  return {
    turnNumber: 4,
    rootInfo: { winrate: 0.5, scoreLead: 0, visits: 32 },
    moveInfos: moves,
    humanPolicy: human && policy,
  };
}
// A fixed stream so every draw in these tests can be replayed.
function stream(seed = 7) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

test("board points and KataGo vertices are the same grid, top-left first", () => {
  assert.equal(vertex(0, 9), "A9");
  assert.equal(vertex(80, 9), "J1");
  assert.equal(vertex(-1, 19), "pass");
  assert.equal(vertex(360, 19), "T1");
  for (const size of [9, 13, 19] as const)
    for (let i = -1; i < size * size; i++)
      assert.equal(point(vertex(i, size), size), i);
});

test("a query states Moku's rules, alternates colours and names the rank profile", () => {
  const q = query(9, [40, -1, 20], { turns: [2, 3], visits: 32, grade: 12 });
  assert.deepEqual(q.moves, [
    ["B", "E5"],
    ["W", "pass"],
    ["B", "C7"],
  ]);
  assert.equal(q.komi, 6.5);
  assert.deepEqual(
    [q.rules.scoring, q.rules.ko, q.rules.suicide, q.rules.friendlyPassOk],
    ["AREA", "POSITIONAL", false, false],
  );
  assert.deepEqual(q.overrideSettings, { humanSLProfile: "rank_12k" });
  assert.equal(q.includePolicy, true);
  // Dan play also reads the moves a human of that rank would consider.
  const dan = query(19, [], { turns: [0], visits: 32, grade: -2 });
  assert.equal(dan.overrideSettings?.humanSLProfile, "rank_3d");
  assert.equal(dan.overrideSettings?.humanSLRootExploreProbWeightless, 0.5);
  // Ask Moku is the engine's own reading, with no rank profile at all.
  const ask = query(9, [], { turns: [0], visits: 80, ownership: true });
  assert.equal(ask.overrideSettings, undefined);
  assert.equal(ask.includeOwnership, true);
});

test("every grade from 30 kyu to 9 dan maps to a profile the human network has", () => {
  const seen = new Set<string>();
  for (let grade = 30; grade >= -8; grade--) {
    const name = profile(grade);
    assert.match(name, /^rank_([1-9]|1\d|20)k$|^rank_[1-9]d$/);
    seen.add(name);
  }
  assert.equal(seen.size, 29);
  assert.equal(profile(30), "rank_20k");
  assert.equal(profile(1), "rank_1k");
  assert.equal(profile(0), "rank_1d");
  assert.equal(profile(-8), "rank_9d");
  assert.equal(profile(-40), "rank_9d");
});

test("Moku passes when the engine's best move is to pass, and plays on otherwise", () => {
  const human = { C3: 0.6, D4: 0.4 };
  assert.equal(choose(turn([info("pass", 0, -3)], human), 9, 2, 20, 0), -1);
  // After your pass, Moku agrees to count only if playing on gains nothing.
  const settled = turn([info("C3", 0, -3), info("pass", 1, -2.8)], human);
  assert.equal(choose(settled, 9, 2, 20, 1), -1);
  const open = turn([info("C3", 0, -9), info("pass", 1, -2)], human);
  for (const grade of [30, 12, -8])
    assert.notEqual(choose(open, 9, 2, grade, 1, stream()), -1);
  // With no pass before it, an even pass is not taken while a stone is as good.
  assert.notEqual(choose(settled, 9, 2, 20, 0, stream()), -1);
});

test("a kyu move is one draw from the human network; weaker than 20 kyu runs hotter", () => {
  const t = turn([info("C3", 0, 0)], {
    C3: 0.87,
    D4: 0.09,
    J9: 0.03,
    A1: 0.01,
  });
  const tally = (grade: number) => {
    const random = stream(11);
    const count: Record<string, number> = {};
    for (let i = 0; i < 4000; i++) {
      const v = vertex(choose(t, 9, 2, grade, 0, random), 9);
      count[v] = (count[v] ?? 0) + 1;
    }
    return count;
  };
  const twelve = tally(12);
  assert(Math.abs(twelve.C3 / 4000 - 0.87) < 0.03);
  assert(Math.abs(twelve.D4 / 4000 - 0.09) < 0.03);
  assert(twelve.A1 > 10);
  const thirty = tally(30);
  assert(thirty.C3 < twelve.C3);
  assert(thirty.J9 > 3 * twelve.J9);
  // The extra mistakes stay plausible: a stray point a 20 kyu would almost
  // never choose is not played more often for being a beginner's game.
  assert.equal(thirty.A1, undefined);
  // Only points the human network allows are ever chosen.
  for (const v of Object.keys({ ...twelve, ...thirty }))
    assert(["C3", "D4", "J9", "A1"].includes(v));
});

test("from 1 dan up a tempting move is discounted by the points it really gives away", () => {
  const t = turn([info("C3", 0, -10), info("D4", 1, 2), info("G7", 2, -9.5)], {
    C3: 0.3,
    D4: 0.6,
    G7: 0.05,
    J9: 0.05,
  });
  const share = (grade: number) => {
    const random = stream(5);
    let blunders = 0;
    for (let i = 0; i < 3000; i++)
      if (choose(t, 9, 2, grade, 0, random) === point("D4", 9)) blunders++;
    return blunders / 3000;
  };
  // White to play: D4 hands Black 12 points. A 10 kyu still falls for it.
  assert(share(10) > 0.5);
  assert(share(0) < 0.2);
  assert(share(-8) < share(0));
  assert(share(-8) < 0.01);
});

test("a verdict measures the move played against the engine's choice, for either colour", () => {
  const before = turn([info("C3", 0, 4, 0.7), info("D4", 1, 1, 0.55, 6)]);
  const after = {
    ...turn([]),
    rootInfo: { winrate: 0.3, scoreLead: -5, visits: 30 },
  };
  const same = verdict(before, after, point("C3", 9), 9, 1)!;
  assert.deepEqual([same.loss, same.drop, same.gap], [0, 0, 3]);
  const read = verdict(before, after, point("D4", 9), 9, 1)!;
  assert.equal(read.loss, 3);
  assert(Math.abs(read.drop - 0.15) < 1e-9);
  assert.equal(read.best.move, point("C3", 9));
  assert.deepEqual(read.best.pv, [point("C3", 9), point("E5", 9)]);
  // A move the search never read is judged by the position it led to.
  const unread = verdict(before, after, point("J9", 9), 9, 1)!;
  assert.equal(unread.loss, 9);
  assert.equal(unread.ply, 4);
  // For White the same numbers read the other way: nothing was lost.
  assert.equal(verdict(before, after, point("J9", 9), 9, 2)!.loss, 0);
});

test("Ask Moku returns up to three read lines, the estimate and the game move's cost", () => {
  const t: KataTurn = {
    ...turn([
      info("C3", 0, 4, 0.7, 40),
      info("D4", 1, 3, 0.66, 20),
      info("G7", 2, 1, 0.6, 9),
      info("H8", 3, -2, 0.4, 4),
      info("A1", 4, -20, 0.01, 1),
    ]),
    ownership: Array(81).fill(0.52),
  };
  const next = {
    ...turn([]),
    rootInfo: { winrate: 0.2, scoreLead: -8, visits: 80 },
  };
  const r = reading(t, 9, { move: point("H8", 9), turn: next });
  assert.deepEqual(
    r.lines.map((l) => vertex(l.move, 9)),
    ["C3", "D4", "G7"],
  );
  assert.equal(r.ownership?.[0], 5);
  assert.deepEqual(r.game, { move: point("H8", 9), winrate: 0.4, score: -2 });
  assert.equal(reading(t, 9, { move: 0, turn: next }).game?.score, -8);
  assert.equal(reading(t, 9).game, undefined);
});

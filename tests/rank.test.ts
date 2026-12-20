import test from "node:test";
import assert from "node:assert/strict";
import { opponent, rankName, shortRank, standing } from "../src/rank";

test("ranks read as kyu down to 1, then dan up to 9", () => {
  assert.deepEqual([30, 12.4, 1, 0, -3.6, -8, -20, 99].map(rankName), [
    "30 kyu",
    "12 kyu",
    "1 kyu",
    "1 dan",
    "5 dan",
    "9 dan",
    "9 dan",
    "30 kyu",
  ]);
  assert.equal(opponent(25), 24);
  assert.equal(opponent(-8), -8);
});

test("rank badges use the same rounding, bounds and kyu/dan transition", () => {
  assert.deepEqual([99, 26.4, 1, 0, -3.6, -8, -20].map(shortRank), [
    "30k",
    "26k",
    "1k",
    "1d",
    "5d",
    "9d",
    "9d",
  ]);
});

test("placement moves fast, then settles", () => {
  assert.deepEqual(standing([]), { grade: 25, games: 0, settled: false });
  assert.equal(standing([true]).grade, 21);
  assert(standing([false]).grade > 25);
  // A strong newcomer reaches dan level within nine straight wins.
  assert(standing(Array(9).fill(true)).grade <= 0);
  const mixed = standing([true, true, false, true, false, false, true]);
  assert.equal(mixed.settled, true);
  assert.equal(mixed.games, 7);
});

test("the staircase holds Moku near 62% wins for players from 28 kyu to 7 dan", () => {
  let seed = 99;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const truth of [28, 19, 11, 4, -2, -6]) {
    const results: boolean[] = [];
    let mokuWins = 0;
    for (let game = 0; game < 2400; game++) {
      // You are likelier to win the weaker Moku plays relative to your real strength.
      const edge = opponent(standing(results).grade) - truth;
      const won = random() < 1 / (1 + Math.exp(-0.45 * edge));
      results.push(won);
      if (game >= 400 && !won) mokuWins++;
    }
    const rate = mokuWins / 2000;
    assert(rate > 0.6 && rate < 0.65, `true grade ${truth}: Moku won ${rate}`);
    // And the rank it shows you ends within two stones of the truth.
    assert(Math.abs(standing(results).grade - truth) < 3.5, String(truth));
  }
});

import { checkpointHistory } from "./checkpoint-history";
test("Tear: older placement writes never override a newer check", async () => {
  await checkpointHistory();
});

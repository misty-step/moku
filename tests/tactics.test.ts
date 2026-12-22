import { test } from "node:test";
import assert from "node:assert/strict";
import { handicapPoints, initial, play, replay, score } from "../src/go";
import { pointIndex } from "../src/geometry";
import { query } from "../src/kata";
import { boardFacts, cue, moveFacts, reason } from "../src/tactics";
import { clean } from "../src/accounts";
import { counted, fresh, won } from "../src/study";
import type { Size } from "../src/types";

const at = (v: string, size = 9) => pointIndex(v, size)!;
const moves = (text: string) => text.split(" ").map((v) => at(v));
const game = (text: string) => replay(9, moves(text));

test("atari, the saving move and a capture are read from the rules", () => {
  const threatened = game("E5 D5 A1 F5 A2 E6 A3");
  // White's three stones leave Black E5 one liberty at E4.
  assert.deepEqual(boardFacts(threatened).stones_in_atari, [
    { color: "Black", stones: ["E5"], last_liberty: "E4" },
  ]);
  const black = game("E5 D5 A1 F5 A2 E6 A3 C1");
  assert.deepEqual(moveFacts(black, at("E4")).saves_from_atari, [["E5"]]);
  const taken = game("E5 D5 A1 F5 A2 E6 A3 E4");
  assert.deepEqual(boardFacts(taken).last_move_captured, ["E5"]);
  assert.match(cue(taken, 1).text, /^Moku captured a stone\./);
  assert.match(cue(threatened, 1).text, /your stone at E5 has one liberty/);
});

test("a ko is named, the retake is banned at once and allowed later", () => {
  // Black D5 E6 E4, White F6 G5 F4 E5; Black takes E5 from F5.
  const before = game("D5 F6 E6 G5 E4 F4 A1 E5");
  const facts = moveFacts(before, at("F5"));
  assert.equal(facts.takes_a_ko, true);
  const after = play(before, at("F5"))!;
  assert.equal(boardFacts(after).ko_point_forbidden_now, "E5");
  assert.equal(play(after, at("E5")), null);
  const later = play(play(after, at("J9"))!, at("H1"))!;
  assert.equal(moveFacts(later, at("E5")).retakes_the_ko, true);
});

test("a diagonal neighbour is never reported as touching", () => {
  const facts = moveFacts(game("E5"), at("F6"));
  assert.deepEqual(facts.touches_opponent_stones, []);
  assert.deepEqual(facts.diagonal_to_but_not_touching, ["E5"]);
  assert.match(reason(game("E5"), at("E6"), 0), /presses on Black’s stone at E5/);
});

test("handicap stones are on the board, White moves first and the engine is told", () => {
  for (const size of [9, 13, 19] as Size[])
    for (let n = 2; n <= 9; n++)
      assert.equal(new Set(handicapPoints(size, n)).size, n);
  const p = initial(9, { handicap: 4, komi: 0.5 });
  assert.equal(p.turn, 2);
  assert.equal(p.board.filter((c) => c === 1).length, 4);
  assert.equal(score(p).white, 0.5);
  const q = query(9, [at("E5")], { turns: [1], visits: 2, rules: p }) as any;
  assert.equal(q.komi, 0.5);
  assert.equal(q.initialStones.length, 4);
  assert.equal(q.initialPlayer, "W");
  assert.equal(q.moves[0][0], "W");
});

test("colour, handicap and komi survive sync, and only even games rank", () => {
  const g = fresh("solo", 9, { handicap: 2, komi: 0.5, side: 2 });
  const saved = clean({
    ...g,
    pos: { size: 9, moves: [], handicap: 2, komi: 0.5 },
  })!;
  assert.equal(saved.side, 2);
  assert.deepEqual(saved.pos, { size: 9, moves: [], handicap: 2, komi: 0.5 });
  assert.equal(clean({ ...g, pos: { size: 9, moves: [], handicap: 40 } }), null);
  const resigned = { ...g, resigned: 1 as const };
  assert.equal(won(resigned), true);
  assert.equal(counted({ ...resigned, pos: { ...g.pos, moves: Array(30).fill(-1) } }), false);
});

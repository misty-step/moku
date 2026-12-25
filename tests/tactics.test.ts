import { test } from "node:test";
import assert from "node:assert/strict";
import { handicapPoints, initial, play, replay, score } from "../src/go";
import { pointIndex } from "../src/geometry";
import { query } from "../src/kata";
import {
  boardFacts,
  cue,
  isBeginnerRank,
  koPoint,
  koPoints,
  moveEffects,
  moveFacts,
  reason,
  showBeginnerCues,
} from "../src/tactics";
import { clean } from "../src/accounts";
import { counted, fresh, won } from "../src/study";
import type { Size } from "../src/types";

const at = (v: string, size = 9) => pointIndex(v, size)!;
const moves = (text: string) => text.split(" ").map((v) => (v === "pass" ? -1 : at(v)));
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

test("koPoint detects delayed and multi-stone positional superko bans", () => {
  // Audit counterexample 1 (delayed superko after a 2-stone capture and pass):
  // After White captures A9+B9 from C9, Black plays A9 and White passes.
  // B9 would capture C9 and restore move 9's board, so B9 is forbidden by ko.
  const delayed = game("A9 A8 B9 B8 D9 A1 C8 A2 D8 C9 A9 pass");
  assert.equal(play(delayed, at("B9")), null);
  assert.equal(koPoint(delayed), at("B9"));
  assert.deepEqual(koPoints(delayed), [at("B9")]);
  assert.equal(boardFacts(delayed).ko_point_forbidden_now, "B9");

  // Immediate multi-stone capture positional superko:
  // Board before A9 has Black B9/D9/C8 and White A8/B8. Black adds A9, then
  // White captures both A9 and B9 at C9; Black immediately playing B9 would
  // capture C9 and restore the exact board before A9.
  const multi = game("B9 A8 D9 B8 C8 A1 A9 C9");
  assert.equal(play(multi, at("B9")), null);
  assert.equal(koPoint(multi), at("B9"));
  assert.deepEqual(koPoints(multi), [at("B9")]);
});

test("retakesKo stays false on a brand-new ko even when that point was played earlier", () => {
  // Audit counterexample 2: A9 was played earlier in the game (Black move 3,
  // White move 10), then White plays A8 on move 18 without capturing Black A9.
  // Black capturing A8 at A9 starts a fresh ko, not a ko retake.
  const freshKo = game(
    "D6 D9 A9 A8 B8 B9 C9 C8 A7 A9 D7 C6 B7 pass C9 B9 pass A8",
  );
  const effects = moveEffects(freshKo, at("A9"))!;
  assert.equal(effects.takesKo, true);
  assert.equal(effects.retakesKo, false);
  assert.equal(moveFacts(freshKo, at("A9")).retakes_the_ko, false);
  assert.notEqual(reason(freshKo, at("A9"), 0), "It takes back the ko.");
});

test("cue preserves own atari warning during a ko capture and separates own vs opponent atari", () => {
  // Audit counterexample 3: Black takes the ko at F5 while White's J9 is in atari.
  // For White (me=2), J9 is an own stone in atari and F5 is Black's opponent stone.
  const koWithOwnAtari = game("D5 F6 E6 G5 E4 F4 H9 J9 A1 E5 F5");
  const whiteCue = cue(koWithOwnAtari, 2);
  assert.match(whiteCue.text, /Moku captured a stone\./);
  assert.match(whiteCue.text, /your stone at J9 has one liberty left\./);
  assert.match(whiteCue.text, /Ko: no retaking at E5 yet\./);
  // Own threatened stones and opponent ataris are strictly separated.
  assert.deepEqual(whiteCue.ownAtari, [at("J9")]);
  assert.deepEqual(whiteCue.atari, [at("J9")]);
  assert.deepEqual(whiteCue.opponentAtari, [at("F5")]);
  assert(!whiteCue.atari.includes(at("F5")));
});

test("Beginner-only threatened-stone highlight policy blocks 2P, online, stronger ranks and off state", () => {
  const base = {
    mode: "solo" as const,
    review: false,
    ended: false,
    passes: 0,
    beginnerCues: true,
    known: false,
    grade: 25,
  };
  // Allowed for unranked or beginner (30k-15k) in live solo play when enabled.
  assert.equal(showBeginnerCues(base), true);
  assert.equal(showBeginnerCues({ ...base, known: true, grade: 20 }), true);
  assert.equal(showBeginnerCues({ ...base, known: true, grade: 15 }), true);

  // Off when Beginner cues are disabled (decoupled from coaching voice).
  assert.equal(showBeginnerCues({ ...base, beginnerCues: false }), false);

  // Never forced in local 2-player or online friend games, even if enabled.
  assert.equal(showBeginnerCues({ ...base, mode: "local" }), false);
  assert.equal(showBeginnerCues({ ...base, mode: "live" }), false);
  assert.equal(showBeginnerCues({ ...base, mode: "correspondence" }), false);

  // Never shown for Intermediate (14k-1k) or Strong (1d-9d) ranks.
  assert.equal(isBeginnerRank(14, true), false);
  assert.equal(isBeginnerRank(10, true), false);
  assert.equal(isBeginnerRank(0, true), false);
  assert.equal(showBeginnerCues({ ...base, known: true, grade: 14 }), false);
  assert.equal(showBeginnerCues({ ...base, known: true, grade: 10 }), false);
  assert.equal(showBeginnerCues({ ...base, known: true, grade: 0 }), false);
  assert.equal(showBeginnerCues({ ...base, known: true, grade: -4 }), false);

  // Never shown during review, scoring or after game end.
  assert.equal(showBeginnerCues({ ...base, review: true }), false);
  assert.equal(showBeginnerCues({ ...base, ended: true }), false);
  assert.equal(showBeginnerCues({ ...base, passes: 2 }), false);
});

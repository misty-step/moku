import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import {
  arrange,
  parse,
  region,
  themeName,
  tierName,
  tierOrder,
  words,
} from "../src/bank";
import { point } from "../src/geometry";
import { group, play } from "../src/go";

const dir = "data/puzzles/";
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
const read = (f: string) => JSON.parse(readFileSync(dir + f, "utf8"));
const bank = arrange(files.flatMap((f) => parse(read(f))));

test("every verified puzzle, answer and refutation plays out legally", () => {
  const raw = files.flatMap((f) => read(f).puzzles);
  assert.equal(bank.length, raw.length, "Ids are unique");
  assert(bank.length >= 221);
  assert.deepEqual([...new Set(bank.map((p) => p.start.size))].sort(), [13, 19, 9]);
  for (const p of bank) {
    const v = p.verified!;
    p.start.board.forEach(
      (c, i) => c && assert(group(p.start, i).liberties.length, p.id),
    );
    assert.equal(v.line[0], p.targets[0], p.id);
    assert(v.traps.length, p.id);
    for (const line of [v.line, ...v.traps.map((t) => t.line)]) {
      let pos = p.start;
      for (const m of line) {
        const next = play(pos, m);
        assert(next, `${p.id}: ${line}`);
        pos = next;
      }
    }
    for (const t of v.traps) {
      assert(!p.targets.includes(t.line[0]), p.id);
      assert(t.line.length >= 3 && t.line.length <= 6, p.id);
      assert(v.chance - t.chance >= 0.2, p.id);
    }
  }
});

test("a trap plays back the file's exact refutation", () => {
  const raw = read("moku_verified_puzzles.json").puzzles[0];
  const [p] = parse({ puzzles: [raw] });
  // B F5, then W F6, B E6, W G6, B E5, W D7.
  assert.deepEqual(
    [raw.traps[0].move, ...raw.traps[0].refutation_pv],
    ["F5", "F6", "E6", "G6", "E5", "D7"],
  );
  assert.deepEqual(p.verified!.traps[0].line, [41, 32, 31, 33, 40, 21]);
});

test("a hint, a wrong move, a trap and the answer each say something different", () => {
  for (const p of bank) {
    const trap = p.verified!.traps[0].line[0];
    const said = [
      words(p, "task", -1),
      words(p, "hint", -1),
      words(p, "point", -1),
      words(p, "wrong", trap),
      words(p, "trap", trap),
      words(p, "solved", p.targets[0]),
    ];
    assert.equal(new Set(said).size, said.length, p.id);
    assert.doesNotMatch(said.join(" "), /undefined|NaN|null/, p.id);
  }
  assert.equal(region(0, 9), "in the upper left");
  assert.equal(region(40, 9), "in the centre");
  assert.equal(region(18 * 19 + 9, 19), "along the bottom");
});

test("a newcomer has puzzles at their level, and every goal is concrete and true", () => {
  // Moku greets a new player at 24 kyu.
  assert(bank.filter((p) => tierOrder(p.verified!.tier) <= -24).length >= 15);
  assert(tierOrder(bank[0].verified!.tier) <= -24, "The list starts there");
  assert.deepEqual(bank.map((p) => p.number), bank.map((_, i) => i + 1));
  for (const p of bank) {
    assert.match(
      p.task!,
      /^(Capture|Save|Trap) (the|\d+) (black|white) stones? at [A-T]\d+$|^Connect (Black|White)’s groups$|^Keep (Black|White) about (a point|\d+ points) ahead$|^Win about (a point|\d+ points) for (Black|White)$/,
      p.id,
    );
    const taken = play(p.start, p.targets[0])!.captures[p.start.turn - 1];
    const says = /^Capture (the|\d+)/.exec(p.task!)?.[1];
    assert.equal(says === "the" ? 1 : +(says ?? 0), taken, p.id);
    // Naming the stones never gives the answer away.
    const named = / at ([A-T]\d+)/.exec(p.task!)?.[1];
    assert.notEqual(named, point(p.targets[0], p.start.size), p.id);
  }
});

test("later drops may bring new ranks and themes without new code", () => {
  assert.deepEqual(
    ["3d+", "10k", "1k", "25k", "5k"].sort((a, b) => tierOrder(a) - tierOrder(b)),
    ["25k", "10k", "5k", "1k", "3d+"],
  );
  assert.equal(tierName("3d+"), "3 dan and up");
  assert.equal(themeName("snapback"), "Snapback");
  assert.equal(themeName("double-ko"), "double-ko");
});

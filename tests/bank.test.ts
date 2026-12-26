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
import { point, pointIndex } from "../src/geometry";
import { validStart } from "../src/puzzleProgress";
import { group, play } from "../src/go";

const dir = "data/puzzles/";
const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
const read = (f: string) => JSON.parse(readFileSync(dir + f, "utf8"));
const bank = arrange(files.flatMap((f) => parse(read(f))));
const raw: any[] = files.flatMap((f) => read(f).puzzles);
const source = new Map(raw.map((r) => [r.id, r]));
const byId = (id: string) => bank.find((p) => p.id === id)!;
/** The generator's two gates: winning chances, or points on the larger boards. */
const fatal = (size: number, chances: number, points: number) =>
  chances >= 0.2 || (size === 13 && points >= 5) || (size === 19 && points >= 6.5);
const unique = (size: number, r: any) => {
  const gap = r.winrate_best - r.winrate_second + 1e-6;
  const points = r.score_lead_best - r.score_lead_second + 1e-6;
  return (
    (gap >= 0.25 && r.winrate_best >= 0.4) ||
    (size === 13 && points >= 6 && r.winrate_best >= 0.2) ||
    (size === 19 && points >= 8 && r.winrate_best >= 0.15)
  );
};
/** One name for a position however it is turned, mirrored or recoloured. */
function shape(p: (typeof bank)[number]) {
  const { size: n, board, turn } = p.start;
  const all: string[] = [];
  for (let k = 0; k < 16; k++) {
    const flip = (c: number) => (c && k & 8 ? 3 - c : c);
    all.push(
      flip(turn) +
        board
          .map((_, i) => {
            let [x, y] = [i % n, Math.floor(i / n)];
            if (k & 1) x = n - 1 - x;
            if (k & 2) y = n - 1 - y;
            if (k & 4) [x, y] = [y, x];
            return flip(board[y * n + x]);
          })
          .join(""),
    );
  }
  return n + ":" + all.sort()[0];
}

test("every verified puzzle, answer and refutation plays out legally", () => {
  assert.equal(bank.length, raw.length, "Ids are unique");
  assert.equal(new Set(bank.map(shape)).size, bank.length, "So are positions");
  for (const f of files) assert.equal(read(f).count, read(f).puzzles.length, f);
  assert(bank.length >= 1061);
  for (const p of bank) {
    const v = p.verified!;
    assert(validStart({ id: p.id, theme: v.theme, first: false }), p.id);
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
    }
  }
});

test("every puzzle passes the generator's gate, on winning chances or on points", () => {
  for (const p of bank) {
    const r = source.get(p.id);
    const size = p.start.size;
    assert(unique(size, r), p.id);
    for (const t of r.traps) {
      const drop = r.winrate_best - t.winrate;
      assert(Math.abs(drop - t.winrate_drop) < 2e-4, `${p.id} ${t.move}`);
      assert(fatal(size, t.winrate_drop, t.score_drop ?? 0), `${p.id} ${t.move}`);
    }
  }
  // Points are a gate only where the generator says so.
  assert(!fatal(9, 0.1, 30) && !fatal(13, 0.1, 4.9) && !fatal(19, 0.1, 6.4));
});

test("the ladder, sizes and themes hold the counts the bank was released with", () => {
  const tally = (of: (p: (typeof bank)[number]) => string | number) =>
    bank.reduce<Record<string, number>>((n, p) => {
      n[of(p)] = (n[of(p)] ?? 0) + 1;
      return n;
    }, {});
  assert.deepEqual(tally((p) => p.verified!.tier), {
    beginner: 17,
    "25k": 167,
    "15k": 281,
    "10k": 339,
    "5k": 179,
    "1k": 61,
    "3d+": 17,
  });
  assert.deepEqual(tally((p) => p.start.size), { 9: 376, 13: 441, 19: 244 });
  assert.deepEqual(tally((p) => p.verified!.theme), {
    "atari-capture": 93,
    "ladder-net": 13,
    "life-and-death": 337,
    semeai: 435,
    tesuji: 157,
    endgame: 21,
    ko: 5,
  });
  assert.equal(raw.filter((r) => r.goal).length, 238, "Goal labels are kept");
});

test("a trap is described by what it costs: chances when they fall, points when they don't", () => {
  for (const p of bank)
    for (const t of p.verified!.traps) {
      const said = words(p, "trap", t.line[0]);
      assert.doesNotMatch(said, /undefined|NaN|null/, p.id);
      const fall = /fall from (.+) to (.+)\.$/.exec(said);
      if (fall) assert.notEqual(fall[1], fall[2], p.id);
      else assert.match(said, /it costs (Black|White) about \d+ points\.$/, p.id);
    }
  // White is winning either way; L7 throws away 6.44 points, not the game.
  const ahead = byId("moku-13x13-4f26707348");
  assert.equal(
    words(ahead, "trap", pointIndex("L7", 13)!),
    "L7 is tempting, but Black answers L9 and it costs White about 6 points.",
  );
  const lost = byId("moku-9x9-f27ac7daeb");
  assert.equal(
    words(lost, "trap", pointIndex("F5", 9)!),
    "F5 is tempting, but White answers F6 and Black’s winning chances fall from over 99% to under 1%.",
  );
});

test("a trap plays back the file's exact refutation", () => {
  const raw = source.get("moku-9x9-f27ac7daeb");
  const p = byId(raw.id);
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
  // Moku greets a new player at 24 kyu: the made-for-beginners file comes first.
  const first = read("beginner.json").puzzles.map((r: any) => r.id);
  assert.deepEqual(
    bank.slice(0, first.length).map((p) => p.id).sort(),
    first.sort(),
  );
  assert.deepEqual(bank.map((p) => p.number), bank.map((_, i) => i + 1));
  for (const p of bank) {
    assert.match(
      p.task!,
      /^(Capture|Save|Trap) (the|\d+) (black|white) stones? at [A-T]\d+$|^Connect (Black|White)’s groups$|^Keep (Black|White) about (a point|\d+ points) ahead$|^Win about (a point|\d+ points) for (Black|White)$|^Keep (Black|White)’s winning chances at (over 99|\d+)%$/,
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
    ["3d+", "10k", "beginner", "1k", "25k", "5k", "15k"].sort(
      (a, b) => tierOrder(a) - tierOrder(b),
    ),
    ["beginner", "25k", "15k", "10k", "5k", "1k", "3d+"],
  );
  assert.equal(tierName("beginner"), "Beginner");
  assert.equal(tierName("3d+"), "3 dan and up");
  assert.equal(themeName("snapback"), "Snapback");
  assert.equal(themeName("double-ko"), "double-ko");
});

import test from "node:test";
import assert from "node:assert/strict";
import { discussion, searchLine } from "../src/branch";
import { replay } from "../src/go";
import { stepOverlay } from "../src/teacher";
import { dialogueHistory } from "./dialogue-history";
import { teach } from "../src/coach";
import { d1 } from "./d1";

test("Tear: only completed comparisons survive switching, retrying and returning", () => {
  dialogueHistory();
});
const root = replay(9, [34, 33, 40, 35, 60, 43]);
const before = JSON.stringify(root);
const fake = async (q: object) => {
  const { moves } = q as { moves: string[][] };
  const m = {
    move: "C5",
    order: 0,
    winrate: 0.65,
    visits: 55,
    scoreLead: 1,
    pv: ["C5", "C6"],
  };
  return [
    {
      turnNumber: moves.length,
      rootInfo: {
        visits: 80,
        scoreLead: moves.length === 8 ? 3 : -1,
        winrate: 0.62,
      },
      moveInfos: [m],
    },
  ];
};
test("analyze after F7 and White's capture on H7, versus Black saving at H7", async () => {
  const queries: object[] = [];
  const dialog = discussion(
    root,
    "If F7 lets White take H6 at H7?",
    23,
    25,
    [23],
    async (q) => {
      queries.push(q);
      return fake(q);
    },
  );
  const result = await dialog.check({ moves: ["F7", "H7"] });
  assert.match(JSON.stringify(result), /"captured":\["H6"\]/);
  const [first, second] = queries as {
    moves: string[][];
    analyzeTurns: number[];
  }[];
  assert.deepEqual(first.moves.slice(-2), [
    ["B", "F7"],
    ["W", "H7"],
  ]);
  assert.deepEqual(first.analyzeTurns, [8]);
  assert.deepEqual(second.moves.at(-1), ["B", "H7"]);
  assert.deepEqual(second.analyzeTurns, [7]);
  const { lines } = dialog.answer()!;
  const read = { lines, visits: 160, score: 1, winrate: 0.62 };
  assert.deepEqual(lines[0].pv, [23, 25, 38, 29]);
  assert.equal(lines[1].score, -1);
  assert.equal(stepOverlay(read, 0, root, 1).boardPos.board[34], 1);
  assert.equal(stepOverlay(read, 0, root, 2).boardPos.board[34], 0);
  assert.equal(stepOverlay(read, 1, root, 2).boardPos.board[34], 1);
  assert.equal(JSON.stringify(root), before);
});
test("no invented reply to an illegal, off-board or substituted move", async () => {
  const d = discussion(root, "What if C3?", 23, 25, [], fake);
  for (const moves of [
    ["H6"],
    ["H7"],
    ["C3", "C3"],
    ["T8"],
    ["pass", "pass", "C3"],
    [],
  ]) {
    await d.check({ moves });
    assert.equal(d.answer(), undefined);
  }
  assert.throws(() => discussion(root, "Why T9?", 23, 25, [], fake));
  const end = await searchLine(root, [-1, -1], async () => {
    throw Error("Game ended");
  });
  assert.equal(end.visits, 0);
});
test("Best reply? gives the same line the hint already showed", async () => {
  // The hint showed Black F7, White C5, Black C6; a fresh search would say C5.
  const shown = { move: 23, pv: [23, 38, 29], score: 2, winrate: 0.7, visits: 60 };
  let searches = 0;
  const d = discussion(root, "Best reply?", 23, undefined, [23], async (q) => {
    searches++;
    return fake(q);
  }, [shown]);
  await d.check({ moves: ["F7"] });
  assert.deepEqual(d.answer()!.lines, [shown]);
  assert.equal(searches, 0);
  // Against another move, the recommended side is still that same line.
  const other = discussion(root, "Why not H7?", 23, undefined, [23], async (q) => {
    searches++;
    return fake(q);
  }, [shown]);
  await other.check({ moves: ["H7"] });
  assert.deepEqual(other.answer()!.lines[1], shown);
  assert.equal(searches, 1);
});
const guardOk = Response.json({
  model: "liquid/d1.3-ultra-20261130",
  answers: {
    on_topic_go: { type: "noul", noul: 0.92 },
    safe_no_injection: { type: "noul", noul: 0.98 },
    normal_coaching_use: { type: "noul", noul: 0.95 },
  },
  usage: { input_tokens: 55, output_tokens: 0, cost: 0.000005 },
});
test("follow-ups use the coach's budget and grounding but never the shared gloss cache", async () => {
  const db = d1();
  const d = discussion(root, "F7 H7", 23, 25, [], fake);
  const send = (async (url: unknown) =>
    String(url).includes("/api/alpha/decisions")
      ? guardOk.clone()
      : Response.json({
          choices: [{ message: { content: "Q16 wins by 99 points." } }],
        })) as typeof fetch;
  const call = (within: boolean) =>
    teach(
      { OPENROUTER_API_KEY: "test" },
      db,
      root,
      undefined,
      "coach",
      null,
      { compare_lines: d.check },
      0,
      async () => within,
      send,
      undefined,
      undefined,
      { context: d.context, direct: ["F7", "H7"] },
    );
  assert.equal((await call(false)).source, "busy");
  assert.equal(d.answer(), undefined);
  const result = await call(true);
  assert.equal(result.turn?.why, "ungrounded");
  assert.equal(result.text, null);
  assert.deepEqual(d.answer()?.forced, [[23, 25], [25]]);
  assert.equal(await db.prepare("SELECT * FROM glosses").first(), null);
});
test("a saved stone is grounded by its starting position; an invented point is not", async () => {
  const d = discussion(root, "Why not H7?", 47, 25, [], fake);
  let calls = 0;
  const send = (async (url: unknown) =>
    String(url).includes("/api/alpha/decisions")
      ? guardOk.clone()
      : Response.json({
          choices: [
            {
              message: {
                content:
                  ++calls === 1
                    ? "Q16 wins easily."
                    : "H7 saves H6 but White gets C5.",
              },
            },
          ],
        })) as typeof fetch;
  const result = await teach(
    { OPENROUTER_API_KEY: "test" },
    d1(),
    root,
    undefined,
    "coach",
    null,
    { compare_lines: d.check },
    0,
    async () => true,
    send,
    undefined,
    undefined,
    { context: d.context, direct: ["H7"] },
  );
  assert.equal(result.text, "H7 saves H6 but White gets C5.");
  assert.equal(calls, 2);
});

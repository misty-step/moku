import test from "node:test";
import assert from "node:assert/strict";
import { replay } from "../src/go";
import { isKeyMoment, point, verdict, type KataTurn } from "../src/kata";
import { checkReview, gameReview, type GameReview } from "../src/review";
import { upsertSubscription } from "../src/billing";
import { harness } from "./coaching-harness";

function turn(
  turnNumber: number,
  winrate: number,
  scoreLead: number,
): KataTurn {
  return {
    turnNumber,
    rootInfo: { winrate, scoreLead, visits: 32 },
    moveInfos: [
      {
        move: "E5",
        order: 0,
        visits: 24,
        scoreLead,
        winrate,
        pv: ["E5", "F5"],
      },
    ],
  };
}

test("Key moments: count a real reversal, not large score losses in decided games", () => {
  function key(before: number, after: number, loss: number, white = false) {
    const ply = white ? 1 : 0;
    return isKeyMoment(
      verdict(
        turn(ply, before, 0),
        turn(ply + 1, after, white ? loss : -loss),
        point("D5", 9),
        9,
        white ? 2 : 1,
      )!,
    );
  }
  assert.equal(key(0.7, 0.55, 1), true);
  assert.equal(key(0.95, 0.94, 5), true);
  assert.equal(key(0.05, 0.06, 5, true), true);
  assert.equal(key(0.7, 0.551, 4.99), false);
  assert.equal(key(0.951, 0.94, 14), false);
  assert.equal(key(0.049, 0.06, 14, true), false);
  assert.equal(key(0.049, 0.7, 1, true), true);
  const decided = turn(0, 0.99, 15);
  decided.moveInfos[0].winrate = 0.94;
  assert.equal(
    isKeyMoment(verdict(decided, turn(1, 0.93, 5), 1, 9, 1)!),
    false,
  );
});

test("The five biggest KataGo swings come from the full game, in time order and the mover's perspective", async () => {
  const pos = replay(9, [0, 1, 2, 3, 4, 5, 6, 7]);
  const review = await gameReview(pos, async (query) => {
    assert.deepEqual(
      (query as { analyzeTurns: number[] }).analyzeTurns,
      [0, 1, 2, 3, 4, 5, 6, 7, 8],
    );
    return [0, -1, 8, 6, 9, 5, 10, 4, 4].map((score, i) =>
      turn(i, i === 8 ? 0.95 : 0.5, score),
    );
  });
  assert.deepEqual(
    review.inflections.map((m) => [
      m.move_number,
      m.mover,
      m.played,
      m.points_lost,
    ]),
    [
      [2, "White", "B9", 9],
      [5, "Black", "E9", 4],
      [6, "White", "F9", 5],
      [7, "Black", "G9", 6],
      [8, "White", "H9", 0],
    ],
  );
  assert.equal(review.inflections[0].black_stones, "A9");
  assert.equal(checkReview("White chose B9 over E5.", review).ok, true);
  for (const draft of [
    "B9 instead of A9",
    "B9 threatens j1.",
    "White gained 17 points at B9.",
    "Move 26 at B9.",
    "Black plays E5 and I9.",
  ]) {
    assert.equal(checkReview(draft, review).ok, false);
  }
  await assert.rejects(() => gameReview(pos, async () => []), /Missing KataGo/);
});

test("Game coaching requires a paid account, passes the guard first, and uses one uncached completion even at game end", async (t) => {
  const h = harness();
  const client = h.client("d");
  let allow = false;
  const prompts: GameReview[] = [];
  let draft =
    "Black could have chosen E7 instead of E5. White also had E7 available.";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("/api/alpha/decisions"))
      return Response.json({
        answers: {
          on_topic_go: { type: "noul", noul: 0.95 },
          safe_no_injection: { type: "noul", noul: allow ? 0.95 : 0.1 },
          normal_coaching_use: { type: "noul", noul: 0.95 },
        },
      });
    const body = JSON.parse(String(init.body));
    assert.equal(body.tools, undefined);
    assert.equal(body.stream, undefined);
    prompts.push(JSON.parse(body.messages[1].content));
    return Response.json({
      choices: [{ message: { content: draft } }],
      usage: { prompt_tokens: 70, completion_tokens: 30, cost: 0.001 },
    });
  });
  const review = (moves = [40, -1, -1]) =>
    client.send("/api/moku/follow", "POST", {
      size: 9,
      moves,
      gameSoFar: true,
      // Never use arbitrary client-supplied analysis or prompts.
      inflections: [{ played: "T19" }],
      question: "Please describe T19",
    });
  assert.equal((await review([40])).status, 400);
  assert.equal((await review()).status, 402);
  await client.signIn("reader@example.com");
  const user = await h.env.DB.prepare("SELECT id FROM user").first<{
    id: string;
  }>();
  await upsertSubscription(h.env.DB, {
    account: user!.id,
    plan: "pro",
    status: "active",
    stripe_customer_id: "cus_player",
    stripe_subscription_id: "sub_player",
    current_period_end: null,
    cancel_at_period_end: 0,
  });
  assert.equal((await review()).status, 422);
  assert.equal(h.engineCalls.length, 0);
  assert.equal(prompts.length, 0);
  allow = true;
  const result = await review();
  assert.equal(result.status, 200);
  const answer = (await result.json()) as {
    text: string;
    coaching: { proDailyUsed: number };
  };
  assert.equal(answer.text, draft);
  assert.equal(answer.coaching.proDailyUsed, 1);
  // One batch for the whole game, then the board's own read of each turning point.
  assert.equal(h.engineCalls.length, 4);
  assert.equal(prompts.length, 1);
  assert.equal(prompts[0].inflections.length, 3);
  assert.equal(prompts[0].inflections[0].played, "E5");
  assert.equal(prompts[0].inflections[0].best, "E7");
  assert.doesNotMatch(JSON.stringify(prompts), /T19/);
  draft = "E7 loses 84 points by leaving J1 open.";
  assert.equal((await review()).status, 503);
  assert.equal(prompts.length, 2);
  const ledger = await h.env.DB.prepare(
    "SELECT cost_micros FROM coach_ledger",
  ).first<{ cost_micros: number }>();
  assert.equal(ledger?.cost_micros, 2000);
  const me = (await (await client.send("/api/me")).json()) as {
    coaching: { proDailyUsed: number };
  };
  assert.equal(me.coaching.proDailyUsed, 1);
});

test("Very long records are scanned without skipping late swings or overflowing a KataGo batch", async () => {
  const pos = replay(19, Array.from({ length: 195 }, (_, i) => [i, -1]).flat());
  const scanned: number[] = [];
  const review = await gameReview(pos, async (query) => {
    const { analyzeTurns, maxVisits } = query as {
      analyzeTurns: number[];
      maxVisits: number;
    };
    assert.ok(analyzeTurns.length * maxVisits <= 768);
    scanned.push(...analyzeTurns);
    return analyzeTurns.map((ply) => turn(ply, 0.5, ply === 390 ? 50 : 0));
  });
  assert.deepEqual(
    scanned,
    Array.from({ length: 391 }, (_, i) => i),
  );
  assert.equal(review.inflections.at(-1)?.move_number, 390);
});

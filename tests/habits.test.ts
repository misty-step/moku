import test from "node:test";
import assert from "node:assert/strict";
import { upsertSubscription } from "../src/billing";
import { store } from "../src/accounts";
import { habits, type HabitReport } from "../src/habits";
import { d1 } from "./d1";
import { habitHistory } from "./habit-history";
import { harness } from "./coaching-harness";

const game = (id: number) => ({
  id: "board" + id,
  updated: id * 100,
  mode: "solo",
  pos: { size: 9, moves: [40, 30, 20, -1, -1] },
  moments: [
    { ply: 0, best: 31, loss: 3.26, drop: 0.02 },
    { ply: 1, best: 33, loss: 15, drop: 0.4 }, // not mine
    { ply: 2, best: 40, loss: 20, drop: 0.5 }, // occupied
  ],
});

test("Tear: habit reports follow account-scoped updates, undo and stale devices", async () => {
  const result = await habitHistory();
  assert.equal(result.status, "passed", result.failure?.message);
});

test("Old and new games yield only repeated, attributable legal examples, once per board", async () => {
  const db = d1();
  for (const account of ["ana", "ben"]) {
    await db
      .prepare(
        "INSERT INTO games(account,id,updated,record) VALUES (?, ?, ?, ?)",
      )
      .bind(account, "board1", 100, JSON.stringify(game(1)))
      .run();
  }
  await store(db, "ana", [
    game(2),
    { ...game(4), mode: "local" },
    { ...game(5), pos: { size: 9, moves: [0, 0, -1, -1] } },
    { ...game(6), pos: { size: 9, moves: [0, 1] } },
    { ...game(7), mode: "live" },
  ]);
  assert.deepEqual(await habits(db, "ana"), { games: 2, patterns: [] });
  const old = await db
    .prepare(
      "SELECT account FROM games WHERE habits IS NOT NULL AND id='board1'",
    )
    .all<{ account: string }>();
  assert.deepEqual(
    old.results.map((x) => x.account),
    ["ana"],
  );
  await store(db, "ana", [game(3)]);
  const { games, patterns } = await habits(db, "ana");
  assert.equal(games, 3);
  assert.equal(patterns.length, 2);
  assert.equal(patterns[0].games, 3);
  const loss = patterns.find((p) => p.title.includes("points"));
  assert.deepEqual(
    loss?.examples,
    [3, 2].map((n) => ({
      id: "board" + n,
      updated: n * 100,
      size: 9,
      move: 1,
      played: "E5",
      best: "E6",
      loss: 3.3,
    })),
  );
  assert.deepEqual(await habits(db, "ben"), { games: 1, patterns: [] });
});

test("A single game cannot establish a habit; pass and one-liberty evidence comes from replay", async () => {
  const db = d1();
  const boards = [
    [40, 9, 0, 1, -1, 20, -1, -1],
    [20, -1, -1],
    [1, -1, -1],
  ];
  await store(
    db,
    "ana",
    boards.map((moves, i) => ({
      id: String(i),
      mode: "solo",
      updated: i + 1,
      pos: { size: 9, moves },
    })),
  );
  assert.deepEqual(await habits(db, "ana"), { games: 3, patterns: [] });
  await store(db, "ana", [
    {
      id: "3",
      mode: "solo",
      updated: 4,
      pos: { size: 9, moves: [30, 9, 0, 1, -1, 40, -1, -1] },
    },
  ]);
  const { patterns } = await habits(db, "ana");
  assert.deepEqual(
    patterns
      .find((p) => p.title.includes("liberty"))
      ?.examples.map((e) => e.played),
    ["A9", "A9"],
  );
  assert.deepEqual(
    patterns
      .find((p) => p.title.includes("Passed"))
      ?.examples.map((e) => e.move),
    [5, 5],
  );
});

test("Only White's moves are attributed to White; personal sample capped at 20", async () => {
  const db = d1();
  await store(
    db,
    "white",
    Array.from({ length: 25 }, (_, n) => ({
      ...game(n + 1),
      mode: "live",
      online: { me: 2, joined: true, deadline: null },
    })),
  );
  const report = await habits(db, "white");
  assert.equal(report.games, 20);
  assert(report.patterns.length);
  for (const p of report.patterns) {
    assert.equal(p.games, 20);
    assert.deepEqual(
      p.examples.map((e) => e.played),
      ["D6", "D6"],
    );
  }
});

test("A session, not a seat or a requested account, authorizes habit memory; only valid coach selections consume replies", async (t) => {
  const h = harness({
    FREE_COACH_LIMIT: "1",
    PRO_DAILY_COACH_LIMIT: "1",
    MASTER_MONTHLY_COACH_LIMIT: "2",
  });
  const ana = h.client("a"),
    ben = h.client("b");
  const path = "/api/me/habits";
  let calls = 0;
  let reply = "1. 55 invented wins at T19";
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    calls++;
    if (url.endsWith("/decisions"))
      return Response.json({
        answers: {
          on_topic_go: { noul: 1 },
          safe_no_injection: { noul: 1 },
          normal_coaching_use: { noul: 1 },
        },
      });
    const messages = JSON.parse(String(init.body)).messages;
    assert.doesNotMatch(
      JSON.stringify(messages),
      /board1|board2|board3|example.com/,
    );
    return Response.json({ choices: [{ message: { content: reply } }] });
  });
  await ana.signIn("ana@example.com");
  await ben.signIn("ben@example.com");
  assert.equal((await h.client("a").send(path)).status, 401);
  assert.equal(
    (await ana.send(path, "GET", undefined, { "x-moku-account": "not-ana" }))
      .status,
    409,
  );
  await ana.send("/api/me/games", "PUT", { games: [game(1), game(2)] });
  const ask = async () =>
    (await (await ana.send(path, "POST", {})).json()) as HabitReport;
  assert.deepEqual(await ask(), { games: 2, patterns: [] });
  await ana.send("/api/me/games", "PUT", { games: [game(3)] });
  assert.deepEqual(
    await (
      await ben.send(path + "?account=ana", "POST", { account: "ana" })
    ).json(),
    { games: 0, patterns: [] },
  );
  const free = (await (await ana.send(path)).json()) as HabitReport;
  assert.equal(free.games, 3);
  assert.equal(calls, 0);
  const invalid = await ask();
  assert.equal(calls, 2);
  assert.equal(invalid.focus, undefined);
  assert.doesNotMatch(JSON.stringify(invalid), /invented|T19/);
  assert.equal(invalid.coaching?.freeUsed, 0);
  reply = "1";
  const valid = await ask();
  assert.equal(valid.focus, 0);
  assert.match(valid.practice!, /E5/);
  assert.equal(valid.coaching?.freeUsed, 1);
  const capped = await ask();
  assert.match(capped.notice!, /free coaching/);
  assert.deepEqual(capped.patterns, free.patterns);
  assert.equal(calls, 4);
  const { user } = (await (await ana.send("/api/me")).json()) as {
    user: { id: string };
  };
  for (const [index, plan] of (["pro", "master"] as const).entries()) {
    await upsertSubscription(h.env.DB, {
      account: user.id,
      plan,
      status: "active",
      stripe_customer_id: "cus_a",
      stripe_subscription_id: "sub_a",
      current_period_end: null,
      cancel_at_period_end: 0,
    });
    const paid = await ask();
    assert.equal(paid.coaching?.plan, plan);
    assert.equal(paid.coaching?.proDailyUsed, index + 1);
    assert.equal(paid.coaching?.proMonthlyUsed, index + 1);
    assert.equal(paid.coaching?.heavyUsed, 0);
    const exhausted = await ask();
    assert.match(exhausted.notice!, plan === "pro" ? /today/ : /month/);
    assert.equal(calls, 6 + index * 2);
  }
  const cached = await h.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM glosses",
  ).first<{ n: number }>();
  assert.equal(cached?.n, 0);
  await ana.send("/api/me/leave", "POST");
  assert.equal((await ana.send(path)).status, 401);
});

import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CoordinatesIcon, PassIcon } from "../src/BoardIcons";
import { coachState, playVoice } from "../src/coachState";
import { requests, ledger, visitors } from "./coaching-history";
import { harness } from "./coaching-harness";
import {
  upsertSubscription,
  recordCoachingUse,
  coachingStatus,
  checkCoachingAccess,
} from "../src/billing";

for (const history of [requests, ledger, visitors])
  test("Tear: " + history.name, async () => {
    const result = await history();
    assert.equal(result.status, "passed", result.failure?.message);
  });

test("Idle coach stays Quiet during engine play, not Thinking", () => {
  assert.equal(coachState("quiet", false, false), "Quiet");
  assert.equal(coachState("silent", false, false), "Silent");
  assert.equal(coachState("silent", true, false), "Thinking…");
  assert.equal(coachState("key", false, true), "Coaching");
  assert.equal(playVoice("coach"), "quiet");
});

test("Board controls show A1 for coordinates and a stone passing along an arrow", () => {
  const coordinates = renderToStaticMarkup(createElement(CoordinatesIcon));
  assert.match(coordinates, /aria-hidden="true">A1<\/span>/);
  const pass = renderToStaticMarkup(createElement(PassIcon));
  assert.match(pass, /^<svg.*<path/);
  assert.match(pass, /<circle/);
  assert.doesNotMatch(pass, />A1</);
});

test("Master heavy usage steps down server-side, keeps questions and key moments, resets next month", async () => {
  const h = harness({ MASTER_MONTHLY_TOKEN_LIMIT: "200" });
  const player = h.client("a");
  const explain = () =>
    player.send("/api/moku/explain", "POST", {
      size: 9,
      moves: [],
      played: 40,
      voice: "coach",
      passive: true,
    });
  assert.equal((await explain()).status, 200);
  assert.equal(h.engineCalls.length, 0);
  await player.signIn("master@example.com");
  const user = await h.env.DB.prepare("SELECT id FROM user").first<{
    id: string;
  }>();
  const identity = { account: user!.id, seat: "s", ipHash: null };
  await upsertSubscription(h.env.DB, {
    account: identity.account,
    plan: "master",
    stripe_customer_id: "cus_a",
    stripe_subscription_id: "sub_a",
    status: "active",
    current_period_end: null,
    cancel_at_period_end: 0,
  });
  const now = Date.now();
  const status = async (time = now) =>
    (await coachingStatus(h.env, h.env.DB, identity, time)).status;
  assert.equal(playVoice("coach", await status()), "coach");
  for (const text of [null, "lesson"])
    await recordCoachingUse(
      h.env.DB,
      identity,
      "master",
      now,
      {
        text,
        spent: { prompt_tokens: 90, completion_tokens: 10, cost: 0.0007 },
      },
      true,
    );
  assert.equal(playVoice("coach", await status()), "key");
  const access = await checkCoachingAccess(h.env, h.env.DB, identity);
  assert.equal(access.allowed, true);
  assert.equal(access.status.proDailyUsed, 1);
  assert.equal(access.status.heavyUsed, 200);
  const used = await h.env.DB.prepare("SELECT * FROM coach_ledger").first();
  assert.deepEqual(
    { ...used },
    {
      account: identity.account,
      month: new Date(now).toISOString().slice(0, 7),
      prompt_tokens: 180,
      completion_tokens: 20,
      cost_micros: 1400,
      every_tokens: 200,
    },
  );
  const answer = await explain();
  assert.equal(h.engineCalls.length, 1);
  assert.equal(((await answer.json()) as { text: string | null }).text, null);
  assert.equal(playVoice("coach", await status(now + 32 * 86400000)), "coach");
});

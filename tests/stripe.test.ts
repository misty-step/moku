import assert from "node:assert/strict";
import test from "node:test";
import { stripeHistory } from "./stripe-history";
import { harness } from "./coaching-harness";
import { upsertSubscription } from "../src/billing";

test("Tear: abandoned and completed checkouts leave at most one payable link", async () => {
  const report = await stripeHistory(process.env.STRIPE_REPLAY);
  assert.equal(report.status, "passed", report.failure?.message);
});

test("Concurrent Free plan requests never create two Checkout sessions", async (t) => {
  const h = harness();
  const player = h.client("d");
  await player.signIn("first@example.com");
  let calls = 0;
  let arrived!: () => void;
  let finish!: () => void;
  const started = new Promise<void>((resolve) => {
    arrived = resolve;
  });
  const held = new Promise<void>((resolve) => {
    finish = resolve;
  });
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      calls++;
      assert.match(input, /checkout\/sessions$/);
      assert.match(String(init.body), /price_moku_master_15/);
      arrived();
      await held;
      return Response.json({
        id: "cs_tier",
        url: "https://checkout.stripe.com/c/pay/cs_tier",
      });
    },
  );
  const first = player.send("/api/billing/checkout", "POST", {
    plan: "master",
  });
  await started;
  const second = await player.send("/api/billing/checkout", "POST", {
    plan: "pro",
  });
  finish();
  assert.equal(second.status, 409);
  assert.equal((await first).status, 200);
  assert.equal(calls, 1);
});

test("Nonterminal billing never falls back to Checkout when entitlement lapses or Portal is unavailable", async (t) => {
  const h = harness();
  const player = h.client("d");
  await player.signIn("existing@example.com");
  const account = (await h.env.DB.prepare("SELECT id FROM user").first<{
    id: string;
  }>())!.id;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (input: string) => {
    calls++;
    assert.match(input, /billing_portal\/sessions$/);
    return Response.json({
      url: "https://billing.stripe.com/p/session/bps_existing",
    });
  });
  const switchTier = () =>
    player.send("/api/billing/checkout", "POST", { plan: "pro" });
  for (const status of [
    "active",
    "trialing",
    "paused",
    "unpaid",
    "incomplete",
    "past_due",
  ]) {
    await upsertSubscription(h.env.DB, {
      account,
      status,
      plan: "master",
      stripe_subscription_id: "sub_existing",
      stripe_customer_id: status === "active" ? null : "cus_existing",
      cancel_at_period_end: 0,
      current_period_end: Date.now() - 1000,
    });
    const res = await switchTier();
    assert.equal(res.status, status === "active" ? 404 : 200);
  }
  assert.equal(calls, 5);
  h.env.STRIPE_PORTAL_CONFIG_ID = undefined;
  assert.equal((await switchTier()).status, 503);
  assert.equal(calls, 5);
});

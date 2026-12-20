import test from "node:test";
import assert from "node:assert/strict";
import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CoachingBudget } from "../src/CoachingBudget";
import {
  coachingStatus,
  type CoachingStatus,
  upsertSubscription,
} from "../src/billing";
import { d1 } from "./d1";

async function budget(plan: CoachingStatus["plan"]) {
  const db = d1();
  const account = "player";
  if (plan !== "free")
    await upsertSubscription(db, {
      account,
      plan,
      stripe_customer_id: "cus_player",
      stripe_subscription_id: "sub_player",
      status: "active",
      current_period_end: null,
      cancel_at_period_end: 0,
    });
  const { status } = await coachingStatus(
    {
      FREE_COACH_LIMIT: "7",
      PRO_DAILY_COACH_LIMIT: "23",
      PRO_MONTHLY_COACH_LIMIT: "239",
      MASTER_DAILY_COACH_LIMIT: "55",
      MASTER_MONTHLY_COACH_LIMIT: "555",
      MASTER_MONTHLY_TOKEN_LIMIT: "76543",
    },
    db,
    { account, seat: "here", ipHash: null },
  );
  return { ...status, billingOn: true };
}

function render(
  coaching: CoachingStatus,
  surface: ComponentProps<typeof CoachingBudget>["surface"],
  signedIn = true,
) {
  return renderToStaticMarkup(
    createElement(CoachingBudget, {
      coaching,
      surface,
      signedIn,
      onAccount: () => {},
      onBilling: () => {},
    }),
  )
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");
}
const surfaces = ["account", "voice", "insight"] as const;

test("The free comparison puts unlimited play before both plans and uses the server's prices and caps", async () => {
  const free = await budget("free");
  free.plans.pro.priceUsd = 8;
  free.plans.master.priceUsd = 17;
  const account = render(free, "account");
  assert.match(
    account,
    /free forever.*Moku Pro \$8\/mo.*23 replies\/day · 239\/month.*Choose Moku Pro.*Moku Master \$17\/mo.*55 replies\/day · 555\/month.*44 replies\/day, 444\/month or 76,543 tokens\/month.*Choose Moku Master/,
  );
  assert.doesNotMatch(render(free, "account", false), /Choose Moku/);
  for (const surface of surfaces) {
    assert.match(render(free, surface), /7 of 7 free Ask Moku replies left/);
    assert.match(
      render({ ...free, freeRemaining: 0 }, surface),
      /free forever/,
    );
  }
});

test("Even before the first reply, each paid view shows both counters and Account offers only subscription management", async () => {
  for (const tier of ["pro", "master"] as const) {
    const status = await budget(tier);
    for (const surface of surfaces) {
      assert.match(
        render(status, surface),
        tier === "pro"
          ? /0 \/ 23 today 0 \/ 239 this month/
          : /0 \/ 55 today 0 \/ 555 this month/,
      );
    }
    const account = render(status, "account");
    assert.match(account, /Manage billing or cancel/);
    assert.match(
      account,
      tier === "pro" ? /Switch to Moku Master/ : /Switch to Moku Pro/,
    );
    assert.doesNotMatch(account, /Choose Moku/);
  }
  const interrupted = render(
    { ...(await budget("free")), portal: true },
    "account",
  );
  assert.match(interrupted, /Manage billing or cancel/);
  assert.doesNotMatch(interrupted, /Choose Moku/);
});

test("Every move fallback explains the right reset in all surfaces", async () => {
  const today = {
    ...(await budget("master")),
    steppedDown: true,
    proDailyUsed: 44,
  };
  for (const surface of surfaces) {
    assert.match(render(today, surface), /Key moments until midnight UTC/);
    assert.match(
      render({ ...today, heavyUsed: today.heavyLimit }, surface),
      /Key moments until next month/,
    );
    assert.match(
      render({ ...today, proMonthlyUsed: 444 }, surface),
      /Key moments until next month/,
    );
  }
});

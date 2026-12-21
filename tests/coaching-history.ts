import { checkProperty, gen } from "@anomaly/tear/pbt";
import { PassiveRequest } from "../src/coachState";
import {
  coachingStatus,
  recordCoachingUse,
  upsertSubscription,
} from "../src/billing";
import assert from "node:assert/strict";
import { d1 } from "./d1";

export function requests(replay?: string) {
  return checkProperty(
    {
      name: "Only the latest live lesson may speak",
      seed: 312,
      maxRuns: 200,
      replay,
    },
    gen.array(gen.int({ min: 0, max: 4 }), { minLength: 1, maxLength: 40 }),
    (history) => {
      const gate = new PassiveRequest();
      const tickets: ReturnType<PassiveRequest["start"]>[] = [];
      for (const event of history) {
        if (event < 2) tickets.push(gate.start());
        else gate.cancel(); // move / undo / switch or failure
        for (const ticket of tickets) {
          const live = ticket === tickets.at(-1) && event < 2;
          assert.equal(ticket.current(), live);
          assert.equal(ticket.signal.aborted, !live);
        }
      }
    },
  );
}

export function ledger(replay?: string) {
  return checkProperty(
    {
      name: "Reserve questions across Every move usage and rollover",
      seed: 231,
      maxRuns: 100,
      replay,
    },
    gen.array(gen.int({ min: 0, max: 5 }), { minLength: 1, maxLength: 22 }),
    async (history) => {
      const db = d1();
      const player = { account: "learner", seat: "seat", ipHash: null };
      await upsertSubscription(db, {
        account: player.account,
        plan: "master",
        stripe_customer_id: "cus_a",
        stripe_subscription_id: "sub_a",
        status: "active",
        current_period_end: null,
        cancel_at_period_end: 0,
      });
      let now = Date.UTC(2026, 1, 1);
      const env = {
        MASTER_MONTHLY_TOKEN_LIMIT: "30",
        MASTER_DAILY_COACH_LIMIT: "5",
        MASTER_MONTHLY_COACH_LIMIT: "10",
      };
      let today = 0,
        month = 0,
        tokens = 0;
      for (const event of history) {
        if (event === 5) {
          now = Date.UTC(2026, new Date(now).getUTCMonth() + 1, 1);
          today = month = tokens = 0;
        } else if (event === 4) {
          now += 86400000;
          today = 0;
        } else if (today < 5 && month < 10) {
          const every = event < 2 && tokens < 30 && today < 4 && month < 8;
          const text = event === 0 ? null : "lesson";
          await recordCoachingUse(
            db,
            player,
            "master",
            now,
            {
              text,
              spent: { prompt_tokens: 7, completion_tokens: 3, cost: 0.002 },
            },
            every,
          );
          if (every) tokens += 10;
          if (text) {
            today++;
            month++;
          }
        }
        const { status } = await coachingStatus(env, db, player, now);
        assert.equal(status.heavyUsed, tokens);
        assert.equal(status.proDailyUsed, today);
        assert.equal(status.proMonthlyUsed, month);
        assert.equal(
          status.steppedDown,
          tokens >= 30 || today >= 4 || month >= 8,
        );
      }
    },
  );
}

// A rate-limit subject is not a trial subject: players may share a club Wi-Fi
// address, change networks or come back to their own browser.
export function visitors(replay?: string) {
  return checkProperty(
    {
      name: "Shared networks never pool free coaching replies",
      seed: 110,
      maxRuns: 90,
      replay,
    },
    gen.array(gen.int({ min: 0, max: 5 }), { minLength: 2, maxLength: 14 }),
    async (history) => {
      const db = d1();
      const consumed = [0, 0, 0];
      for (const id of history) {
        const index = id % 3;
        const identity = {
          account: null,
          seat: "browser" + index,
          ipHash: id < 3 ? "club" : "home",
        };
        const { status } = await coachingStatus({}, db, identity);
        assert.equal(status.freeUsed, consumed[index]);
        if (status.freeRemaining) {
          await recordCoachingUse(db, identity, "free");
          consumed[index]++;
        }
      }
    },
  );
}

import { claimTurn } from "../src/billing";

export function simultaneous(replay?: string) {
  return checkProperty(
    {
      name: "One coaching turn per browser and account",
      seed: 335,
      maxRuns: 70,
      replay,
    },
    gen.array(gen.int({ min: 0, max: 5 }), { minLength: 1, maxLength: 12 }),
    async (history) => {
      const db = d1();
      const a = { account: "learner", seat: "browser", ipHash: null };
      for (const step of history) {
        const second = {
          ...a,
          seat: step % 2 ? "another" : "browser",
          account: step < 2 ? "learner" : step < 4 ? null : "other",
        };
        const [one, two] = await Promise.all([
          claimTurn(db, a, 0),
          claimTurn(db, second, 0),
        ]);
        assert(one);
        assert.equal(
          !!two,
          second.seat !== a.seat && second.account !== a.account,
        );
        // A crash cannot strand the next turn. Late cleanup cannot unlock it.
        const next = await claimTurn(db, a, 600001);
        assert(next);
        await one();
        assert.equal(await claimTurn(db, a, 600002), null);
        await next();
        await two?.();
      }
    },
  );
}

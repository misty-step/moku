import { checkProperty, gen } from "@anomaly/tear/pbt";
import assert from "node:assert/strict";
import {
  confirmCheckoutSession,
  getSubscription,
  openCheckout,
} from "../src/billing";
import { d1 } from "./d1";

const env = {
  STRIPE_SECRET_KEY: "test",
  STRIPE_WEBHOOK_SECRET: "test",
  STRIPE_PRICE_ID: "pro",
  STRIPE_MASTER_PRICE_ID: "master",
  STRIPE_PORTAL_CONFIG_ID: "bpc_moku",
};
const player = { account: "player", email: null, origin: "https://moku.test" };

export function stripeHistory(replay?: string) {
  return checkProperty(
    { name: "One payable link per account", seed: 328, maxRuns: 120, replay },
    gen.array(gen.int({ min: 0, max: 7 }), { minLength: 2, maxLength: 20 }),
    async (history) => {
      const db = d1();
      let number = 0;
      let open: { id: string; price: string } | undefined;
      let paid: { id: string; price: string; status: string } | undefined;
      const send = (async (input, init) => {
        const path = new URL(String(input)).pathname;
        const params = new URLSearchParams(String(init?.body));
        if (path === "/v1/billing_portal/sessions") {
          assert.equal(params.get("configuration"), "bpc_moku");
          return Response.json({ url: "portal" });
        }
        if (path === "/v1/checkout/sessions") {
          assert.ok(!open, "A second payable link would escape");
          assert.ok(
            !paid || paid.status === "canceled",
            "A subscriber entered Checkout",
          );
          assert.ok(new Headers(init?.headers).get("Idempotency-Key"));
          open = {
            id: "cs_" + ++number,
            price: params.get("line_items[0][price]")!,
          };
          return Response.json({ id: open.id, url: open.id });
        }
        if (path.endsWith("/expire")) {
          assert.ok(open && path.endsWith(open.id + "/expire"));
          open = undefined;
          return Response.json({ status: "expired" });
        }
        if (open && path.endsWith("/" + open.id))
          return Response.json({ status: "open", url: open.id });
        assert.ok(paid);
        if (path.endsWith("/" + paid.id))
          return Response.json({
            status: "complete",
            client_reference_id: player.account,
            subscription: "sub_" + paid.id,
          });
        assert.ok(path.endsWith("/subscriptions/sub_" + paid.id));
        return Response.json({
          id: "sub_" + paid.id,
          status: paid.status,
          customer: "cus_moku",
          items: { data: [{ price: { id: paid.price } }] },
        });
      }) as typeof fetch;
      for (const action of history) {
        if (action < 2) {
          const plan = action ? "master" : "pro";
          const link = await openCheckout(env, db, { ...player, plan }, send);
          if (paid && paid.status !== "canceled") {
            assert.equal(link?.url, "portal");
          } else {
            assert.equal(link?.url, open?.id);
            assert.equal(open?.price, plan);
          }
          continue;
        }
        if (action === 2 && open) {
          // Paid on another device; a webhook may not have arrived yet.
          paid = { ...open, status: "active" };
          open = undefined;
          continue;
        }
        if (!paid || paid.status === "canceled") continue;
        if (action === 3) paid.price = "master";
        if (action === 4) paid.price = "pro";
        if (action === 5) paid.status = "past_due";
        if (action === 6) paid.status = "canceled";
        if (action === 7) paid.status = "active";
        await confirmCheckoutSession(env, db, player.account, paid.id, send);
        const row = await getSubscription(db, player.account);
        assert.equal(row?.status, paid.status);
        assert.equal(
          row?.plan,
          paid.status === "canceled" ? "free" : paid.price,
        );
      }
    },
  );
}

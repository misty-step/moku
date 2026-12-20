import worker from "../src/worker";
import { point, type KataTurn } from "../src/kata";
import { d1 } from "./d1";

const origin = "https://moku.test";

const turn = (turnNumber: number): KataTurn => ({
  turnNumber,
  rootInfo: { winrate: 0.54, scoreLead: 1.4, visits: 80 },
  moveInfos: [
    {
      move: "E7",
      order: 0,
      visits: 50,
      winrate: 0.56,
      scoreLead: 1.8,
      pv: ["E7", "F7"],
    },
    {
      move: "D4",
      order: 1,
      visits: 20,
      winrate: 0.51,
      scoreLead: 0.4,
      pv: ["D4", "C4"],
    },
  ],
  ownership: Array(81).fill(0.1),
  humanPolicy: Array.from({ length: 82 }, (_, i) =>
    i === point("D4", 9) ? 1 : 0,
  ),
});

export function harness(extraEnv: Record<string, unknown> = {}) {
  const inbox: { to: string; text: string }[] = [];
  const engineCalls: unknown[] = [];
  const env = {
    REVISION: "rev-pro",
    DB: d1(),
    BETTER_AUTH_SECRET: "k7Qm2xV9pL4tR8wZ1nB6cY3hJ5dF0gSaUeXoIrTyWv",
    EMAIL: { send: async (m: { to: string; text: string }) => inbox.push(m) },
    EMAIL_FROM: "moku@forms.example",
    ORIGIN: origin,
    OPENROUTER_API_KEY: "sk-or-test",
    STRIPE_SECRET_KEY: "sk_test_123",
    STRIPE_PRICE_ID: "price_moku_pro_5",
    STRIPE_MASTER_PRICE_ID: "price_moku_master_15",
    STRIPE_PORTAL_CONFIG_ID: "bpc_moku",
    STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
    LIMIT: { limit: async () => ({ success: true }) },
    COACH_LIMIT: { limit: async () => ({ success: true }) },
    ENGINE: {
      getByName: () => ({
        async fetch(url: string, options: RequestInit) {
          if (url.endsWith("/wake")) return Response.json({ ready: true });
          const q = JSON.parse(options.body as string);
          engineCalls.push(q);
          return Response.json(
            (q.analyzeTurns as number[]).map((n) => turn(n)),
          );
        },
      }),
    },
    ...extraEnv,
  } as unknown as Parameters<typeof worker.fetch>[1];
  const ctx = { waitUntil() {} } as unknown as ExecutionContext;

  function client(seatChar: string, ip = "198.51.100.10") {
    let cookie = "";
    const send = async (
      path: string,
      method = "GET",
      data?: object,
      headers: Record<string, string> = {},
    ) => {
      const response = await worker.fetch(
        new Request(origin + path, {
          method,
          redirect: "manual",
          headers: {
            origin,
            cookie,
            "cf-connecting-ip": ip,
            "content-type": "application/json",
            authorization: "Bearer " + seatChar.repeat(64),
            ...headers,
          },
          body: data ? JSON.stringify(data) : undefined,
        }),
        env,
        ctx,
      );
      for (const set of response.headers.getSetCookie()) {
        const [pair] = set.split(";");
        const name = pair.split("=")[0];
        cookie = [
          ...cookie.split("; ").filter((c) => c && !c.startsWith(name + "=")),
          ...(/Max-Age=0/i.test(set) ? [] : [pair]),
        ].join("; ");
      }
      return response;
    };
    const signIn = async (email: string) => {
      await send("/api/auth/sign-in/magic-link", "POST", {
        email,
        callbackURL: "/?signed-in",
      });
      const link = inbox.at(-1)!.text.match(/https:\/\/\S+/)![0];
      await send(link.slice(origin.length));
      // Bind browser seat to account just like the real client does.
      await send("/api/me");
    };
    return { send, signIn };
  }

  const webhook = async (rawBody: string, sig: string | null) =>
    worker.fetch(
      new Request(origin + "/api/billing/webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(sig ? { "stripe-signature": sig } : {}),
        },
        body: rawBody,
      }),
      env,
      ctx,
    );

  return { env, client, webhook, engineCalls };
}

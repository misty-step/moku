import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker";
import { address } from "../src/auth";
import { d1 } from "./d1";

const origin = "https://moku.test";
/** The real Worker with Better Auth on the real schema, and an inbox in
 * place of Cloudflare's email sender. */
function site() {
  const inbox: { to: string; text: string }[] = [];
  const env = {
    REVISION: "abc123",
    DB: d1(),
    BETTER_AUTH_SECRET: "k7Qm2xV9pL4tR8wZ1nB6cY3hJ5dF0gSaUeXoIrTyWv",
    EMAIL: { send: async (m: { to: string; text: string }) => inbox.push(m) },
    EMAIL_FROM: "moku@forms.example",
    ORIGIN: origin,
    LIMIT: { limit: async () => ({ success: true }) },
    COACH_LIMIT: { limit: async () => ({ success: true }) },
  } as unknown as Parameters<typeof worker.fetch>[1];
  const ctx = { waitUntil() {} } as unknown as ExecutionContext;
  /** One browser: its own key and its own cookie jar. */
  function browser(seat: string) {
    let cookie = "";
    const send = async (
      path: string,
      method = "GET",
      data?: object,
      account?: string,
    ) => {
      const response = await worker.fetch(
        new Request(origin + path, {
          method,
          redirect: "manual",
          headers: {
            origin,
            cookie,
            "cf-connecting-ip": "203.0.113." + seat.charCodeAt(0),
            "content-type": "application/json",
            authorization: "Bearer " + seat.repeat(64),
            ...(account ? { "x-moku-account": account } : {}),
          },
          body: data && JSON.stringify(data),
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
    const json = async (path: string, method = "GET", data?: object) =>
      (await (await send(path, method, data)).json()) as any;
    /** Ask for a link, then open the one that arrives. */
    async function signIn(email: string) {
      const asked = await send("/api/auth/sign-in/magic-link", "POST", {
        email,
        callbackURL: "/?signed-in",
      });
      assert.equal(asked.status, 200, await asked.clone().text());
      const mail = inbox.at(-1)!;
      assert.equal(mail.to, email);
      const link = mail.text.match(/https:\/\/\S+/)![0];
      assert(link.startsWith(origin + "/api/auth/magic-link/verify?token="));
      return send(link.slice(origin.length));
    }
    return { send, json, signIn };
  }
  const agent = (path: string, key?: string, method = "GET") =>
    worker.fetch(
      new Request(origin + path, {
        method,
        headers: key ? { authorization: "Bearer " + key } : {},
      }),
      env,
      ctx,
    );
  return { browser, agent, inbox };
}
// Black wins by resignation after 20 moves on 9x9: long enough to be ranked.
const moves = [
  40, 20, 30, 21, 31, 22, 32, 23, 33, 24, 41, 25, 42, 26, 43, 27, 44, 28, 34,
  29,
];
const game = (id: string, updated: number) => ({
  id,
  mode: "solo",
  pos: { size: 9, moves },
  started: updated - 1000,
  updated,
  resigned: 2,
  moments: [{ ply: 2, best: 49, loss: 3.26, drop: 0.08 }],
});

test("a guest signs in by emailed link, keeps their games and finds them on a second device", async () => {
  const s = site();
  const laptop = s.browser("a");
  // A guest is nobody yet, and is told sign-in by email is on offer.
  const guest = await laptop.json("/api/me");
  assert.equal(guest.user, null);
  assert.deepEqual(guest.signIn, { on: true, email: true });
  assert.equal(
    (await laptop.send("/api/me/games", "PUT", { games: [] })).status,
    401,
  );

  const back = await laptop.signIn("ana@example.com");
  assert.equal(back.status, 302);
  assert.equal(back.headers.get("location"), origin + "/?signed-in");
  const me = await laptop.json("/api/me");
  assert.equal(me.user.email, "ana@example.com");
  assert.equal(me.user.passkeys, 0);
  assert.deepEqual(me.games, []);
  // The link works once.
  const again = await s
    .browser("x")
    .send(s.inbox[0].text.match(/https:\/\/\S+/)![0].slice(origin.length));
  assert.match(again.headers.get("location") ?? "", /error=/);

  // The browser uploads what it held as a guest.
  await laptop.json("/api/me/games", "PUT", {
    games: [game("g1", 1000), game("g2", 2000)],
  });
  // On a phone, the same address signs in to the same games.
  const phone = s.browser("b");
  await phone.signIn("ana@example.com");
  const there = await phone.json("/api/me");
  assert.deepEqual(
    there.games.map((g: any) => g.id),
    ["g2", "g1"],
  );
  // Someone else sees none of it.
  const other = s.browser("c");
  await other.signIn("ben@example.com");
  assert.deepEqual((await other.json("/api/me")).games, []);

  // Signing out makes the browser a guest again.
  assert.equal((await phone.send("/api/me/leave", "POST")).status, 200);
  assert.equal((await phone.json("/api/me")).user, null);
  assert.equal((await laptop.json("/api/me")).user.email, "ana@example.com");
});

test("a signed-in player makes a scoped key, sees it once, and an agent reads with it until it is revoked", async () => {
  const s = site();
  const ana = s.browser("a");
  await ana.signIn("ana@example.com");
  await ana.json("/api/me/games", "PUT", {
    games: [
      game("g1", 1000),
      game("g2", 2000),
      { ...game("g3", 3000), resigned: 1 },
    ],
  });
  // Keys need a signed-in player, a name and at least one scope.
  assert.equal((await s.browser("z").send("/api/me/keys")).status, 401);
  assert.equal(
    (await ana.send("/api/me/keys", "POST", { name: "", scopes: ["games"] }))
      .status,
    400,
  );
  assert.equal(
    (
      await ana.send("/api/me/keys", "POST", {
        name: "x",
        scopes: ["everything"],
      })
    ).status,
    400,
  );

  assert.equal(
    (
      await ana.send("/api/me/keys", "POST", {
        name: "No history",
        scopes: ["analysis"],
      })
    ).status,
    400,
  );
  const full = await ana.json("/api/me/keys", "POST", {
    name: "Study agent",
    scopes: ["profile", "games", "analysis"],
  });
  assert.match(full.key, /^moku_\w{20,}$/);
  const narrow = await ana.json("/api/me/keys", "POST", {
    name: "Games only",
    scopes: ["games"],
  });
  // Listing never shows a key again: only its first characters.
  const listed = await ana.json("/api/me/keys");
  assert.equal(listed.keys.length, 2);
  assert.doesNotMatch(JSON.stringify(listed), new RegExp(full.key));
  const mine = listed.keys.find((k: any) => k.id === full.id);
  assert.equal(mine.name, "Study agent");
  assert(full.key.startsWith(mine.start));
  assert.deepEqual(mine.scopes, ["profile", "games", "analysis"]);

  // No key, a made-up key and writes are all refused, with a pointer to the docs.
  assert.equal((await s.agent("/api/v1/me")).status, 401);
  const forged = await s.agent("/api/v1/me", "moku_" + "x".repeat(64));
  assert.equal(forged.status, 401);
  assert.equal(((await forged.json()) as any).docs, "/agents.md");
  assert.equal((await s.agent("/api/v1/me", full.key, "POST")).status, 405);
  // The index needs no key and says where everything is.
  const index = (await (await s.agent("/api/v1")).json()) as any;
  assert.equal(index.docs, origin + "/agents.md");

  const profile = (await (await s.agent("/api/v1/me", full.key)).json()) as any;
  assert.equal(profile.email, "ana@example.com");
  assert.deepEqual(profile.games, {
    total: 3,
    finished: 3,
    in_progress: 0,
    against_moku: 3,
    with_friends: 0,
    by_board_size: { 9: 3, 13: 0, 19: 0 },
  });
  // Won, won, lost: 25 kyu → 21 → 17, then back by 0.6 of the halved step.
  assert.deepEqual(profile.rank, {
    label: "18 kyu",
    settled: false,
    ranked_games: 3,
    wins: 2,
    losses: 1,
  });

  const page = (await (
    await s.agent("/api/v1/games?limit=2", narrow.key)
  ).json()) as any;
  assert.equal(page.total, 3);
  assert.deepEqual(
    page.games.map((g: any) => g.id),
    ["g3", "g2"],
  );
  assert.equal(page.next_cursor, "2");
  const first = page.games[0];
  assert.equal(first.board_size, 9);
  assert.equal(first.updated_at, new Date(3000).toISOString());
  assert.equal(first.started_at, new Date(2000).toISOString());
  assert.deepEqual(first.result, {
    winner: "White",
    by: "resignation",
    margin: null,
    text: "White wins · resignation",
    you_won: false,
  });
  assert.equal(first.rank_before, "17 kyu");
  assert.equal(first.rank_after, "18 kyu");
  assert.equal(first.rank_change_stones, -1.2);
  assert.equal(first.url, origin + "/api/v1/games/g3");
  const rest = (await (
    await s.agent("/api/v1/games?limit=2&cursor=2", narrow.key)
  ).json()) as any;
  assert.deepEqual(
    rest.games.map((g: any) => g.id),
    ["g1"],
  );
  assert.equal(rest.next_cursor, null);

  const one = (await (
    await s.agent("/api/v1/games/g1", full.key)
  ).json()) as any;
  assert.equal(one.moves.length, 20);
  assert.deepEqual(one.moves[0], { number: 1, colour: "Black", point: "E5" });
  assert.match(
    one.sgf,
    /^\(;GM\[1\]FF\[4\].*SZ\[9\]KM\[6\.5\].*RE\[B\+R\];B\[ee\];W\[cc\]/,
  );
  assert.deepEqual(one.analysis.key_moments, [
    {
      move_number: 3,
      colour: "Black",
      played: "D6",
      engine_choice: "E4",
      points_lost: 3.3,
      winrate_lost_percent: 8,
    },
  ]);
  // A key without the scope gets the game but not the analysis, and no profile.
  const bare = (await (
    await s.agent("/api/v1/games/g1", narrow.key)
  ).json()) as any;
  assert.equal(typeof bare.analysis, "string");
  assert.equal(bare.moves.length, 20);
  assert.equal((await s.agent("/api/v1/me", narrow.key)).status, 403);
  assert.equal((await s.agent("/api/v1/games/nope", full.key)).status, 404);

  // Another player can neither read nor revoke it.
  const ben = s.browser("b");
  await ben.signIn("ben@example.com");
  await ben.send("/api/me/keys/" + full.id, "DELETE");
  assert.equal((await s.agent("/api/v1/me", full.key)).status, 200);
  const bens = await ben.json("/api/me/keys", "POST", {
    name: "Ben",
    scopes: ["games"],
  });
  assert.equal((await s.agent("/api/v1/games/g1", bens.key)).status, 404);

  // Revoked means refused, at once.
  assert.equal(
    (await ana.send("/api/me/keys/" + full.id, "DELETE")).status,
    200,
  );
  assert.equal((await s.agent("/api/v1/me", full.key)).status, 401);
  assert.equal((await ana.json("/api/me/keys")).keys.length, 1);
});

test("sign-in links can't be requested in bulk from one address", async () => {
  const s = site();
  const one = s.browser("a");
  const asked = [];
  for (let i = 0; i < 12; i++)
    asked.push(
      (
        await one.send("/api/auth/sign-in/magic-link", "POST", {
          email: `guess${i}@example.com`,
        })
      ).status,
    );
  assert.deepEqual(asked, [...Array(10).fill(200), 429, 429]);
  assert.equal(s.inbox.length, 10);
  // Someone elsewhere is unaffected.
  const other = await s
    .browser("b")
    .send("/api/auth/sign-in/magic-link", "POST", { email: "ben@example.com" });
  assert.equal(other.status, 200);
});

test("without a signing secret, sign-in is plainly off and play is untouched", async () => {
  const env = {
    REVISION: "abc123",
    DB: d1(),
    LIMIT: { limit: async () => ({ success: true }) },
  } as unknown as Parameters<typeof worker.fetch>[1];
  const ctx = { waitUntil() {} } as unknown as ExecutionContext;
  const get = (path: string) =>
    worker.fetch(
      new Request(origin + path, {
        headers: { authorization: "Bearer " + "a".repeat(64) },
      }),
      env,
      ctx,
    );
  assert.equal((await get("/api/auth/get-session")).status, 503);
  assert.equal((await get("/api/v1/me")).status, 503);
  const me = (await (await get("/api/me")).json()) as any;
  assert.equal(me.user, null);
  assert.deepEqual(me.signIn, { on: false, email: false });
});

test("an account made with a passkey alone has no address to show", () => {
  assert.equal(address("5f0c@passkey.invalid"), null);
  assert.equal(address("player@example.com"), "player@example.com");
});

test("Only a signed-in player's newest valid placement follows them and later games refine it", async () => {
  const s = site();
  const a = s.browser("a"),
    b = s.browser("b");
  const path = "/api/me/placement";
  const seed = { grade: 12, updated: 1500 };
  assert.equal((await a.send(path, "PUT", seed)).status, 401);
  await a.signIn("ana@example.com");
  for (const grade of [-9, 31, 0.5, "8"])
    assert.equal((await a.send(path, "PUT", { ...seed, grade })).status, 400);
  await a.json(path, "PUT", seed);
  await a.json("/api/me/games", "PUT", { games: [game("old", 1000)] });
  const key = await a.json("/api/me/keys", "POST", {
    name: "Rank",
    scopes: ["profile"],
  });
  const profile = async () =>
    (await (await s.agent("/api/v1/me", key.key)).json()) as any;
  assert.equal((await profile()).rank.label, "12 kyu");
  assert.equal((await profile()).rank.ranked_games, 0);
  assert.equal((await profile()).games.total, 1);
  await b.signIn("ana@example.com");
  assert.deepEqual((await b.json("/api/me")).placement, seed);
  await b.json("/api/me/games", "PUT", { games: [game("later", 2000)] });
  assert.equal((await profile()).rank.label, "8 kyu");
  assert.equal((await profile()).rank.ranked_games, 1);
  assert.equal((await profile()).rank.wins, 1);
  const other = s.browser("c");
  await other.signIn("ben@example.com");
  assert.equal((await other.json("/api/me")).placement, null);
});

test("puzzles merge across devices independently of games and only for their signed-in owner", async () => {
  const s = site();
  const a = s.browser("a"),
    b = s.browser("b"),
    other = s.browser("c");
  const path = "/api/me/puzzles";
  const id = "moku-9x9-fbadbd6bd5";
  const start = { id, theme: "atari-capture", first: false };
  const hint = { id, solved: false, start };
  const legacy = { id: "moku-9x9-fffffffffe", solved: true };
  const lesson = { id: "learn-ko", solved: true };
  const data = { results: [hint, legacy, lesson] };
  assert.equal((await a.json("/api/me")).puzzles, undefined);
  assert.equal((await a.send(path, "PUT", data, "unknown")).status, 401);
  await a.signIn("ana@example.com");
  await b.signIn("ana@example.com");
  await other.signIn("ben@example.com");
  const owner = (await a.json("/api/me")).user.id;
  assert.equal((await other.send(path, "PUT", data, owner)).status, 409);
  assert.equal((await a.send(path, "PUT", data)).status, 400);
  for (const bad of [
    null,
    { ...hint, solved: 1 },
    { ...hint, id: "learn-ko" },
    { ...hint, start: { ...start, first: "true" } },
    { ...hint, start: { ...start, theme: "anything" } },
    { id: "some private words", solved: true },
  ]) {
    assert.equal(
      (await a.send(path, "PUT", { results: [bad] }, owner)).status,
      400,
    );
  }
  assert.equal((await a.send(path, "PUT", data, owner)).status, 200);
  const first = (await b.json("/api/me?since=9999999999999")).puzzles;
  assert.deepEqual(first, { revision: 1, results: [hint, legacy, lesson] });
  const retry = { ...hint, solved: true, start: { ...start, first: true } };
  const update = await b.send(
    path + "?puzzlesSince=1",
    "PUT",
    { results: [retry] },
    owner,
  );
  assert.deepEqual(await update.json(), {
    revision: 2,
    results: [{ ...hint, solved: true }],
  });
  // A second device played a puzzle that the account already solved before
  // first tries were recorded. It must not manufacture a score for that badge.
  await b.send(
    path,
    "PUT",
    {
      results: [{ ...legacy, start: { ...start, id: legacy.id, first: true } }],
    },
    owner,
  );
  assert.deepEqual(
    (await b.json("/api/me")).puzzles.results.find(
      (x: { id: string }) => x.id === legacy.id,
    ),
    legacy,
  );
  // An old copy and a duplicate solve neither change the outcome nor move the cursor.
  await a.send(path, "PUT", data, owner);
  await b.send(path, "PUT", { results: [retry] }, owner);
  assert.deepEqual((await a.json("/api/me?puzzlesSince=2")).puzzles, {
    revision: 2,
    results: [],
  });
  assert.deepEqual((await other.json("/api/me")).puzzles, {
    revision: 0,
    results: [],
  });
});

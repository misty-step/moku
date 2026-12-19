import test from "node:test";
import assert from "node:assert/strict";
import * as accounts from "../src/accounts";
import { d1 } from "./d1";

const record = (id: string, updated: number, moves = [40, 20]) => ({
  id,
  mode: "solo",
  pos: { size: 9, moves },
  updated,
});

test("only well-formed game records are stored", () => {
  assert.deepEqual(accounts.clean(record("a", 5)), record("a", 5));
  const extra = { ...record("a", 5), board: "x".repeat(9999), resigned: 2 };
  assert.deepEqual(accounts.clean(extra), { ...record("a", 5), resigned: 2 });
  for (const bad of [
    null,
    "game",
    { ...record("a", 5), id: "../etc" },
    { ...record("a", 5), mode: "ranked" },
    { ...record("a", 5), pos: { size: 10, moves: [] } },
    { ...record("a", 5), pos: { size: 9, moves: [81] } },
    { ...record("a", 5), pos: { size: 9, moves: [1.5] } },
    { ...record("a", 5), updated: "now" },
    { ...record("a", 5), resigned: 3 },
  ])
    assert.equal(accounts.clean(bad), null);
});

test("rank and games follow a player to a second device; the newer copy of a game wins", async () => {
  const db = d1();
  assert.equal((await accounts.seatsOf(db, "phone")).account, null);
  const account = await accounts.open(db, "laptop");
  await accounts.store(db, account, [record("g1", 100), record("g2", 100)]);
  // An older copy from elsewhere does not overwrite; a newer one does.
  await accounts.store(db, account, [
    record("g1", 50, [1]),
    record("g2", 200, [40, 20, 30]),
    { nonsense: true },
  ]);
  const { code } = await accounts.invite(db, account);
  assert.equal(await accounts.join(db, "phone", "WRONGCOD"), null);
  assert.equal(await accounts.join(db, "phone", code), account);
  assert.equal(await accounts.join(db, "tablet", code), null);
  const seen = await accounts.summary(db, account);
  assert.equal(seen.account.devices, 2);
  assert.deepEqual(
    seen.games.map((g) => [g.id, g.pos.moves.length]),
    [
      ["g2", 3],
      ["g1", 2],
    ],
  );
  // A device asks only for what changed since it last looked.
  assert.deepEqual(
    (await accounts.summary(db, account, 100)).games.map((g) => g.id),
    ["g2"],
  );
  assert.deepEqual((await accounts.seatsOf(db, "phone")).seats, [
    account,
    "phone",
    "laptop",
  ]);
});

test("a code expires, and an account with no devices left is removed with its games", async () => {
  const db = d1();
  const now = Date.now();
  const account = await accounts.open(db, "laptop");
  await accounts.store(db, account, [record("g1", 100)]);
  const { code, expires } = await accounts.invite(db, account);
  assert(expires > now + 9 * 60_000 && expires <= Date.now() + 10 * 60_000);
  const other = await accounts.open(db, "phone");
  await accounts.store(db, other, [record("g9", 100)]);
  // Joining moves the phone and leaves its old, now empty, account behind.
  assert.equal(await accounts.join(db, "phone", code), account);
  const left = await db
    .prepare("SELECT COUNT(*) AS n FROM games WHERE account = ?")
    .bind(other)
    .first<{ n: number }>();
  assert.equal(left?.n, 0);
  await accounts.leave(db, "phone");
  assert.equal((await accounts.summary(db, account)).account.devices, 1);
  await accounts.leave(db, "laptop");
  assert.equal(
    (
      await db
        .prepare("SELECT COUNT(*) AS n FROM accounts")
        .first<{ n: number }>()
    )?.n,
    0,
  );
});

test("a Clerk session token is accepted only when signed by this instance and current", async () => {
  const host = "calm-stone-12.clerk.accounts.dev";
  const publishable = "pk_test_" + btoa(host + "$");
  assert.equal(accounts.clerkHost(publishable), host);
  assert.equal(accounts.clerkHost("pk_test_!!"), null);
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  );
  const jwk = {
    ...(await crypto.subtle.exportKey("jwk", pair.publicKey)),
    kid: "k1",
  };
  const asked: string[] = [];
  const load = (async (url: string) => {
    asked.push(url);
    return Response.json({ keys: [jwk] });
  }) as typeof fetch;
  const b64 = (data: string | ArrayBuffer) =>
    Buffer.from(data as string).toString("base64url");
  const now = 1_800_000_000_000;
  async function token(claims: object, kid = "k1") {
    const head = b64(JSON.stringify({ alg: "RS256", kid }));
    const body = b64(JSON.stringify(claims));
    const signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      pair.privateKey,
      new TextEncoder().encode(head + "." + body),
    );
    return head + "." + body + "." + b64(signature);
  }
  const good = {
    iss: "https://" + host,
    sub: "user_1",
    exp: now / 1000 + 60,
    nbf: now / 1000 - 5,
  };
  const check = (t: string | null, key: string | undefined = publishable) =>
    accounts.clerkUser(key, t, load, now);
  assert.equal(await check(await token(good)), "user_1");
  assert.deepEqual(asked, ["https://" + host + "/.well-known/jwks.json"]);
  assert.equal(
    await check(await token({ ...good, exp: now / 1000 - 1 })),
    null,
  );
  assert.equal(
    await check(await token({ ...good, iss: "https://evil.example" })),
    null,
  );
  assert.equal(await check(await token(good, "other")), null);
  const forged = (await token(good)).split(".");
  forged[1] = b64(JSON.stringify({ ...good, sub: "user_2" }));
  assert.equal(await check(forged.join(".")), null);
  assert.equal(await check(null), null);
  // Without a publishable key Clerk is simply off.
  assert.equal(await check(await token(good), ""), null);

  // Signing in on a second device joins the first one's account.
  const db = d1();
  const first = await accounts.signIn(db, "laptop", "user_1");
  assert.equal(await accounts.signIn(db, "phone", "user_1"), first);
  const state = await accounts.summary(db, first);
  assert.deepEqual([state.account.devices, state.account.signedIn], [2, true]);
});

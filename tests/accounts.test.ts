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
  assert.deepEqual(accounts.clean({ ...record("a", 5), started: 3 }), {
    ...record("a", 5),
    started: 3,
  });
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

test("a player's games are kept once each; the newer copy of a game wins", async () => {
  const db = d1();
  await accounts.store(db, "ana", [record("g1", 100), record("g2", 100)]);
  // An older copy from elsewhere does not overwrite; a newer one does.
  await accounts.store(db, "ana", [
    record("g1", 50, [1]),
    record("g2", 200, [40, 20, 30]),
    { nonsense: true },
  ]);
  const games = await accounts.games(db, "ana");
  assert.deepEqual(
    games.map((g) => [g.id, g.updated, g.pos.moves.length]),
    [
      ["g2", 200, 3],
      ["g1", 100, 2],
    ],
  );
  // Only what changed since the last look is sent again.
  assert.deepEqual(
    (await accounts.games(db, "ana", 100)).map((g) => g.id),
    ["g2"],
  );
  // Another player's games are their own.
  assert.deepEqual(await accounts.games(db, "ben"), []);
});

test("friend games follow a player to every browser they are signed in on, and stop when they sign out", async () => {
  const db = d1();
  assert.deepEqual(await accounts.seatsOf(db, "phone"), {
    account: null,
    seats: ["phone"],
  });
  await accounts.bind(db, "phone", "ana");
  await accounts.bind(db, "laptop", "ana");
  await accounts.bind(db, "tablet", "ben");
  assert.deepEqual(await accounts.seatsOf(db, "laptop"), {
    account: "ana",
    seats: ["ana", "laptop", "phone"],
  });
  // Signing in as someone else moves the browser to them.
  await accounts.bind(db, "phone", "ben");
  assert.deepEqual((await accounts.seatsOf(db, "laptop")).seats, [
    "ana",
    "laptop",
  ]);
  await accounts.unbind(db, "laptop");
  assert.deepEqual(await accounts.seatsOf(db, "laptop"), {
    account: null,
    seats: ["laptop"],
  });
});

import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { checkProperty, gen } from "@anomaly/tear/pbt";
import worker, { Match } from "../src/worker";
import type { Game } from "../src/types";
import { d1 } from "./d1";

// Route the real Worker and re-open the object against SQLite for each request,
// including overlapping requests. No match or authority state lives in this shim.
function lobby() {
  const rooms = new Map<string, DatabaseSync>();
  const inbox: { text: string }[] = [];
  const cookies: Record<number, string> = {};
  const env = {
    DB: d1(),
    BETTER_AUTH_SECRET: "k7Qm2xV9pL4tR8wZ1nB6cY3hJ5dF0gSaUeXoIrTyWv",
    EMAIL: { send: async (m: { text: string }) => inbox.push(m) },
    EMAIL_FROM: "moku@forms.example",
    LIMIT: { limit: async () => ({ success: true }) },
    MATCHES: {
      getByName(id: string) {
        const db = rooms.get(id) ?? new DatabaseSync(":memory:");
        rooms.set(id, db);
        const sql = {
          exec(query: string, ...args: string[]) {
            const rows = db.prepare(query).all(...args);
            return { toArray: () => rows };
          },
        };
        return {
          fetch(url: string, options: RequestInit) {
            const match = new Match({
              storage: { sql },
            } as unknown as DurableObjectState);
            return match.fetch(new Request(url, options));
          },
        };
      },
    },
  } as unknown as Parameters<typeof worker.fetch>[1];
  function request(who: number, path: string, payload?: object) {
    const body = payload && JSON.stringify(payload);
    const headers = new Headers();
    if (who) headers.set("Authorization", "Bearer " + String(who).repeat(64));
    const req = new Request("https://example.test/api/games" + path, {
      method: payload ? "POST" : "GET",
      headers,
      body,
    });
    return worker.fetch(req, env, {
      waitUntil() {},
    } as unknown as ExecutionContext);
  }
  /** Any API call as one of the test browsers, with its own cookies. */
  function call(who: number, method: string, path: string, payload?: object) {
    return worker.fetch(
      new Request("https://example.test/api" + path, {
        method,
        redirect: "manual",
        headers: {
          Authorization: "Bearer " + String(who).repeat(64),
          origin: "https://example.test",
          "content-type": "application/json",
          "cf-connecting-ip": "203.0.113." + who,
          cookie: cookies[who] ?? "",
        },
        // A browser sends an empty body, not a missing one, with a bare POST.
        body:
          method === "GET" ? undefined : payload ? JSON.stringify(payload) : "",
      }),
      env,
      { waitUntil() {} } as unknown as ExecutionContext,
    );
  }
  /** Sign this browser in with an emailed link, as a person would. */
  async function signIn(who: number, email: string) {
    const keep = (response: Response) => {
      const set = response.headers.getSetCookie().map((c) => c.split(";")[0]);
      if (set.length) cookies[who] = set.join("; ");
      return response;
    };
    await call(who, "POST", "/auth/sign-in/magic-link", { email });
    const link = inbox.at(-1)!.text.match(/https:\/\/\S+/)![0];
    keep(await call(who, "GET", link.split("/api")[1]));
    // The page then asks who it is, which ties this browser to the player.
    const me = (await (await call(who, "GET", "/me")).json()) as {
      user: { email: string } | null;
    };
    assert.equal(me.user?.email, email);
  }
  return {
    request,
    call,
    signIn,
    close() {
      rooms.forEach((db) => db.close());
    },
  };
}

async function game(response: Response) {
  assert.equal(response.status, 200);
  const result = (await response.json()) as Game;
  assert.ok(result.online);
  assert.ok(!("black" in result || "white" in result));
  return result;
}

test("live game starts on join and expires by server time, not client time", async (t) => {
  let now = 1_000_000;
  t.mock.method(Date, "now", () => now);
  const { request, close } = lobby();
  t.after(close);
  assert.equal((await request(0, "", { mode: "live", size: 9 })).status, 401);
  const first = await game(await request(1, "", { mode: "live", size: 9 }));
  assert.match(first.id, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(first.online?.deadline, null);
  const path = "/" + first.id;
  now += 86_400_000;
  assert.equal(
    (await request(1, path + "/move", { ply: 0, move: 5 })).status,
    409,
  );
  const second = await game(await request(2, path + "/join", {}));
  assert.equal(second.online?.deadline, now + 120_000);
  now += 119_999;
  const moved = await game(
    await request(1, path + "/move", { ply: 0, move: 5 }),
  );
  assert.equal(moved.online?.deadline, now + 120_000);
  now += 120_000;
  assert.equal(
    (await request(2, path + "/move", { ply: 1, move: 6 })).status,
    409,
  );
  const timedOut = await game(await request(1, path));
  assert.equal(timedOut.online?.timeout, 2);
  assert.equal(timedOut.online?.deadline, null);
  assert.deepEqual(timedOut.pos.moves, [5]);
});

test("only legal moves change the score sheet and passes end both seats", async (t) => {
  const { request, close } = lobby();
  t.after(close);
  assert.equal((await request(1, "", { mode: "local", size: 9 })).status, 400);
  assert.equal(
    (await request(1, "", { mode: "live", size: 9, extra: "a".repeat(257) }))
      .status,
    400,
  );
  const { id } = await game(await request(1, "", { mode: "live", size: 19 }));
  const path = "/" + id;
  const host = await game(await request(1, path + "/join", {}));
  assert.equal(host.online?.joined, false);
  const guest = await game(await request(2, path + "/join", {}));
  assert.equal(guest.online?.me, 2);
  const send = (who: number, ply: number, move: number) =>
    request(who, path + "/move", { ply, move });
  assert.equal((await send(1, 0, 360)).status, 200);
  for (const move of [360, 361, -2, 2.7])
    assert.equal((await send(2, 1, move)).status, 400);
  assert.equal((await send(2, 1, -1)).status, 200);
  assert.equal((await send(1, 2, -1)).status, 200);
  assert.equal((await send(2, 3, 111)).status, 409);
  for (const seat of [1, 2]) {
    const final = await game(await request(seat, path));
    assert.deepEqual(final.pos.moves, [360, -1, -1]);
    assert.equal(final.pos.passes, 2);
    assert.equal(final.online?.deadline, null);
  }
});

const history = gen.array(
  gen.constantFrom(
    "wrong turn",
    "race",
    "pass",
    "play",
    "stale",
    "outsider",
    "resign",
  ),
  { minLength: 1, maxLength: 12 },
);

test("Tear: online seat ownership, move ordering, terminal games and SQLite recovery", async (t) => {
  t.mock.method(Date, "now", () => 1_000_000);
  const report = await checkProperty(
    {
      name: "online-game",
      seed: 16325,
      maxRuns: 100,
      replay: process.env.ONLINE_REPLAY,
    },
    history,
    async (actions) => {
      const { request, close } = lobby();
      try {
        const first = await game(
          await request(1, "", { mode: "correspondence", size: 13 }),
        );
        const path = "/" + first.id;
        const seats = await Promise.all(
          [2, 3].map((who) => request(who, path + "/join", {})),
        );
        assert.deepEqual(seats.map((r) => r.status).sort(), [200, 403]);
        const white = seats[0].ok ? 2 : 3;
        const outsider = 5 - white;
        const joined = await game(seats[white - 2]);
        assert.equal(joined.online?.me, 2);
        assert.equal(joined.online?.deadline, 1_000_000 + 3 * 86_400_000);

        const moves: number[] = [];
        let resigned: number | undefined;
        let ended = false;
        for (const action of actions) {
          const ply = moves.length;
          const turn = ply % 2 ? white : 1;
          const other = turn === white ? 1 : white;
          const move =
            action === "pass" ? -1 : action === "resign" ? "resign" : 14 + ply;
          function post(who: number) {
            return request(who, path + "/move", {
              ply: action === "stale" ? ply - 2 : ply,
              move,
            });
          }
          if (action === "outsider") {
            assert.equal((await request(outsider, path)).status, 403);
            assert.equal((await post(outsider)).status, 403);
          } else if (action === "wrong turn") {
            assert.equal((await post(other)).status, 409);
          } else if (ended || action === "stale") {
            assert.equal((await post(turn)).status, 409);
          } else {
            const responses = await Promise.all(
              action === "race" ? [post(turn), post(turn)] : [post(turn)],
            );
            assert.deepEqual(
              responses.map((r) => r.status).sort(),
              action === "race" ? [200, 409] : [200],
            );
            if (move === "resign") resigned = turn === 1 ? 1 : 2;
            else moves.push(move);
            ended =
              Boolean(resigned) || (moves.at(-1) === -1 && moves.at(-2) === -1);
          }
          const observed = await game(await request(other, path));
          assert.deepEqual(observed.pos.moves, moves);
          assert.equal(observed.resigned, resigned);
          assert.equal(observed.online?.deadline === null, ended);
          assert.equal(observed.online?.me, other === 1 ? 1 : 2);
        }
      } finally {
        close();
      }
    },
  );
  t.diagnostic(
    "Tear " +
      report.status +
      ": " +
      report.runs +
      " random histories; seed " +
      report.seed,
  );
});

test("friend games follow a signed-in player to another device, and stay behind when they sign out", async (t) => {
  const { request, call, signIn, close } = lobby();
  t.after(close);
  // Browser 1 starts a game as a guest.
  const first = await game(
    await request(1, "", { mode: "correspondence", size: 9 }),
  );
  const path = "/" + first.id;
  assert.equal((await request(2, path + "/join", {})).status, 200);
  assert.equal((await request(3, path)).status, 403);
  // The same person signs in on browser 1 and then on browser 3.
  await signIn(1, "ana@example.com");
  await signIn(3, "ana@example.com");
  // Someone else signing in gains nothing.
  await signIn(4, "ben@example.com");
  assert.equal((await request(4, path)).status, 403);
  // Browser 3 now sits in Black's seat: it can read and move, as Black only.
  assert.equal((await game(await request(3, path))).online?.me, 1);
  const moved = await game(
    await request(3, path + "/move", { move: 40, ply: 0 }),
  );
  assert.deepEqual(moved.pos.moves, [40]);
  assert.equal(
    (await request(3, path + "/move", { move: 41, ply: 1 })).status,
    409,
  );
  // It cannot also take White in a game its own player started.
  const second = await game(
    await request(3, "", { mode: "correspondence", size: 9 }),
  );
  assert.equal(
    (await game(await request(1, "/" + second.id + "/join", {}))).online
      ?.joined,
    false,
  );
  // Signing out gives the seat back.
  assert.equal((await call(3, "POST", "/me/leave")).status, 200);
  assert.equal((await request(3, path)).status, 403);
  assert.equal((await game(await request(1, path))).online?.me, 1);
});

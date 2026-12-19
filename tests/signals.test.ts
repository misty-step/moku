import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker";
import { explain, facts } from "../src/coach";
import { replay } from "../src/go";
import { point, type KataTurn } from "../src/kata";
import { d1 } from "./d1";

type Sent = { url: string; body: string; type: string | null };
/** The real Worker with outbound calls recorded and a scripted engine. */
function station(vars: object = {}, engine?: (query: any) => KataTurn[]) {
  const sent: Sent[] = [];
  const queries: any[] = [];
  const waits: Promise<unknown>[] = [];
  let allowed = Infinity;
  let lessons = Infinity;
  const env = {
    REVISION: "abc123",
    DB: d1(),
    LIMIT: { limit: async () => ({ success: allowed-- > 0 }) },
    COACH_LIMIT: { limit: async () => ({ success: lessons-- > 0 }) },
    ENGINE: {
      getByName: () => ({
        async fetch(url: string, options: RequestInit) {
          if (url.endsWith("/wake")) return Response.json({ ready: true });
          if (!engine) return Response.json({ error: "down" }, { status: 503 });
          const query = JSON.parse(options.body as string);
          queries.push(query);
          return Response.json(engine(query));
        },
      }),
    },
    ...vars,
  } as unknown as Parameters<typeof worker.fetch>[1];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => void waits.push(p),
  } as unknown as ExecutionContext;
  async function call(path: string, data?: object, key = "a".repeat(64)) {
    const response = await worker.fetch(
      new Request("https://moku.test/api" + path, {
        method: "POST",
        headers: { authorization: "Bearer " + key },
        body: data && JSON.stringify(data),
      }),
      env,
      ctx,
    );
    await Promise.all(waits);
    return response;
  }
  const get = (path: string) =>
    worker.fetch(new Request("https://moku.test/api" + path), env, ctx);
  return {
    call,
    get,
    sent,
    queries,
    limit: (n: number) => (allowed = n),
    lessons: (n: number) => (lessons = n),
  };
}
function outbound(t: test.TestContext, sent: Sent[]) {
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init: RequestInit) => {
      sent.push({
        url: String(url),
        body: String(init.body),
        type: new Headers(init.headers).get("content-type"),
      });
      return new Response("{}");
    },
  );
}
const turn = (
  turnNumber: number,
  moves: [string, number, number][],
): KataTurn => ({
  turnNumber,
  rootInfo: { winrate: 0.4, scoreLead: -2, visits: 32 },
  moveInfos: moves.map(([move, scoreLead, visits], order) => ({
    move,
    order,
    visits,
    winrate: 0.5,
    scoreLead,
    pv: [move],
  })),
  humanPolicy: Array.from({ length: 82 }, (_, i) =>
    i === point("C3", 9) ? 1 : 0,
  ),
});

test("events reach PostHog tagged project=moku, in a closed vocabulary", async (t) => {
  const s = station({ POSTHOG_KEY: "phc_test", ENVIRONMENT: "preview" });
  outbound(t, s.sent);
  const visit = "0123456789abcdef";
  const ok = await s.call("/events", {
    event: "game_finished",
    visit,
    mode: "solo",
    size: 9,
    won: true,
    rank: "21 kyu",
    moves: 54,
    // Whatever a page claims, the Worker's own stamp is what is sent.
    project: "elsewhere",
    email: "someone@example.com",
    note: "<script>",
  });
  // The answer says where the event went and how it was received.
  assert.deepEqual(await ok.json(), { delivered: { posthog: 200 } });
  await s.call("/events", { event: "made_up_event", visit });
  await s.call("/events", { event: "voice_changed", voice: "coach; DROP" });
  assert.equal(s.sent.length, 2);
  const [first, second] = s.sent.map((x) => JSON.parse(x.body));
  assert.equal(s.sent[0].url, "https://us.i.posthog.com/i/v0/e/");
  assert.equal(first.api_key, "phc_test");
  assert.equal(first.event, "game_finished");
  assert.equal(first.distinct_id, visit);
  assert.deepEqual(first.properties, {
    runtime: "browser",
    mode: "solo",
    size: 9,
    won: true,
    rank: "21 kyu",
    moves: 54,
    project: "moku",
    release: "abc123",
    environment: "preview",
    $process_person_profile: false,
    $geoip_disable: true,
  });
  // A value outside the plain pattern is dropped, the event still counts.
  assert.equal(second.properties.voice, undefined);
  assert.equal(second.properties.project, "moku");
});

test("browser and engine failures reach Sentry when a DSN is bound, and PostHog either way", async (t) => {
  const s = station({
    POSTHOG_KEY: "phc_test",
    SENTRY_DSN: "https://pub1234@o1.ingest.sentry.io/4507",
  });
  outbound(t, s.sent);
  const reported = await s.call("/events", {
    event: "error",
    type: "TypeError",
    line: 12,
    column: 4,
  });
  assert.deepEqual(await reported.json(), {
    delivered: { posthog: 200, sentry: 200 },
  });
  // The engine is down: the player gets a plain sentence, the failure is reported.
  const down = await s.call("/moku/move", { size: 9, moves: [40], grade: 20 });
  assert.equal(down.status, 503);
  assert.match(((await down.json()) as { error: string }).error, /engine/);
  const envelopes = s.sent.filter((x) => x.url.includes("sentry.io"));
  assert.equal(envelopes.length, 2);
  assert.equal(
    envelopes[0].url,
    "https://o1.ingest.sentry.io/api/4507/envelope/?sentry_key=pub1234",
  );
  assert.equal(envelopes[0].type, "application/x-sentry-envelope");
  const event = JSON.parse(envelopes[0].body.split("\n")[2]);
  assert.equal(event.release, "abc123");
  assert.deepEqual(event.tags, {
    project: "moku",
    runtime: "browser",
    operation: "uncaught",
  });
  assert.equal(event.exception.values[0].type, "TypeError");
  assert.equal(event.exception.values[0].stacktrace.frames[0].lineno, 12);
  assert.equal(
    JSON.parse(envelopes[1].body.split("\n")[2]).tags.operation,
    "engine move",
  );
  const exceptions = s.sent
    .filter((x) => x.url.includes("posthog"))
    .map((x) => JSON.parse(x.body));
  assert.deepEqual(
    exceptions.map((e) => [e.event, e.properties.project]),
    [
      ["$exception", "moku"],
      ["$exception", "moku"],
    ],
  );
  // With nothing bound, nothing is sent anywhere.
  const quiet = station();
  outbound(t, quiet.sent);
  await quiet.call("/events", { event: "error", type: "TypeError" });
  await quiet.call("/events", { event: "app_opened", voice: "key" });
  assert.equal(quiet.sent.length, 0);
});

test("Moku's move is the engine's: played a stone above you, legal, with a verdict on yours", async () => {
  const s = station({}, (q) =>
    q.analyzeTurns.map((n: number) =>
      n === 1
        ? turn(1, [
            ["G7", 3, 20],
            ["C3", -1, 4],
          ])
        : turn(n, [["C3", -4, 20]]),
    ),
  );
  const response = await s.call("/moku/move", {
    size: 9,
    moves: [40, 20],
    grade: 12,
  });
  assert.equal(response.status, 200);
  const result = (await response.json()) as { move: number; you: any };
  assert.equal(result.move, point("C3", 9));
  assert.equal(s.queries[0].overrideSettings.humanSLProfile, "rank_11k");
  assert.deepEqual(s.queries[0].analyzeTurns, [1, 2]);
  // White played C7 where the engine wanted G7: Black's lead went from 3 to -2... for White that is a gain of nothing lost.
  assert.equal(result.you.played, 20);
  assert.equal(result.you.best.move, point("G7", 9));
  // A point the engine names but the rules forbid is never played.
  const taken = station({}, (q) =>
    q.analyzeTurns.map((n: number) => ({
      ...turn(n, [["E5", 0, 20]]),
      humanPolicy: Array.from({ length: 82 }, (_, i) => (i === 40 ? 1 : 0)),
    })),
  );
  const forced = (await (
    await taken.call("/moku/move", { size: 9, moves: [40], grade: 12 })
  ).json()) as { move: number };
  assert.equal(forced.move, -1);
  assert.notEqual(replay(9, [40, forced.move]), null);
});

test("engine calls need a browser key, a readable position and stay within the rate limit", async () => {
  const s = station({}, (q) =>
    q.analyzeTurns.map((n: number) => turn(n, [["C3", 0, 20]])),
  );
  assert.equal(
    (await s.call("/moku/move", { size: 9, moves: [] }, "nope")).status,
    401,
  );
  for (const bad of [
    { size: 10, moves: [] },
    { size: 9, moves: [40, 40] },
    { size: 9, moves: "E5" },
    { size: 9, moves: Array(801).fill(-1) },
  ])
    assert.equal((await s.call("/moku/ask", bad)).status, 400);
  assert.equal(
    (await s.call("/moku/move", { size: 9, moves: [-1, -1] })).status,
    409,
  );
  assert.equal(s.queries.length, 0);
  assert.equal(
    (await s.call("/moku/ask", { size: 9, moves: [40], next: 20 })).status,
    200,
  );
  assert.deepEqual(s.queries[0].analyzeTurns, [1, 2]);
  assert.equal(s.queries[0].overrideSettings, undefined);
  s.limit(0);
  const limited = await s.call("/moku/ask", { size: 9, moves: [40] });
  assert.equal(limited.status, 429);
  assert.equal(s.queries.length, 1);
});

test("the optional translator only rewords engine facts, and is silent without a key", async () => {
  // The position the player faced, before choosing G3.
  const pos = replay(9, [40, 20]);
  const data = {
    played: 60,
    best: 22,
    pv: [22, 23, 31],
    loss: 4.2,
    drop: 0.12,
  };
  let asked: any = null;
  const send = (async (_url: string, init: RequestInit) => {
    asked = JSON.parse(init.body as string);
    return Response.json({
      choices: [
        {
          message: {
            content: " E7 presses the corner while G3 leaves it open. ",
          },
        },
      ],
    });
  }) as typeof fetch;
  assert.equal(await explain({}, pos, data, send), null);
  assert.equal(asked, null);
  const text = await explain(
    { OPENROUTER_API_KEY: "sk-test" },
    pos,
    data,
    send,
  );
  assert.equal(text, "E7 presses the corner while G3 leaves it open.");
  const prompt = asked!.messages[1].content as string;
  assert.equal(prompt, facts(pos, data));
  assert.match(prompt, /The player chose G3\./);
  assert.match(prompt, /The engine prefers E7, expecting: E7 F7 E6\./);
  assert.match(prompt, /about 4\.2 points and 12 points of win chance/);
  assert.match(prompt, /\n\.\.O\.\.\.\.\.\.\n/);
  assert.match(prompt, /Black is to play\./);
  // Hidden reasoning is off, so the allowance goes to the answer itself.
  assert.deepEqual(asked!.reasoning, { enabled: false });
  assert(asked!.max_tokens >= 150);
  // A failed call teaches nothing rather than inventing something, and says
  // why so the failure can be reported.
  const why: string[] = [];
  const attempt = (send: typeof fetch) =>
    explain({ OPENROUTER_API_KEY: "sk-test" }, pos, data, send, (reason) =>
      why.push(reason),
    );
  const broken = (async () =>
    new Response("no", { status: 500 })) as typeof fetch;
  assert.equal(await attempt(broken), null);
  // What a model that ran out of room while thinking sends back.
  const empty = (async () =>
    Response.json({
      choices: [{ finish_reason: "length", message: { content: null } }],
    })) as typeof fetch;
  assert.equal(await attempt(empty), null);
  const down = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  assert.equal(await attempt(down), null);
  assert.deepEqual(why, ["answered 500", "gave no text", "unreachable"]);
});

test("a translator that fails is reported, and the player just gets no extra sentence", async (t) => {
  const s = station({
    POSTHOG_KEY: "phc_test",
    SENTRY_DSN: "https://pub1234@o1.ingest.sentry.io/4507",
    OPENROUTER_API_KEY: "sk-test",
  });
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init: RequestInit) => {
      if (String(url).includes("openrouter.ai"))
        return Response.json({
          choices: [{ finish_reason: "length", message: { content: null } }],
        });
      s.sent.push({ url: String(url), body: String(init.body), type: null });
      return new Response("{}");
    },
  );
  const response = await s.call("/moku/explain", {
    size: 9,
    moves: [40, 20],
    played: 80,
    best: 22,
    pv: [22, 47],
    loss: 12.7,
    drop: 0.85,
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { text: null });
  const envelope = s.sent.find((x) => x.url.includes("sentry.io"))!;
  const event = JSON.parse(envelope.body.split("\n")[2]);
  assert.equal(event.tags.operation, "coach gave no text");
  assert.equal(event.release, "abc123");
});

test("the translator is paid for once per lesson, within a visitor's limit and the day's allowance", async (t) => {
  const s = station({
    POSTHOG_KEY: "phc_test",
    OPENROUTER_API_KEY: "sk-test",
    COACH_DAILY_CALLS: "2",
  });
  let paid = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init: RequestInit) => {
      if (String(url).includes("openrouter.ai")) {
        paid++;
        return Response.json({
          choices: [{ message: { content: "E7 takes the centre." } }],
          usage: { prompt_tokens: 400, completion_tokens: 20, cost: 0.00005 },
        });
      }
      s.sent.push({ url: String(url), body: String(init.body), type: null });
      return new Response("{}");
    },
  );
  const ask = async (moves: number[], played = 80) =>
    (
      (await (
        await s.call("/moku/explain", {
          size: 9,
          moves,
          played,
          best: 22,
          pv: [22, 47],
          loss: 12.7,
          drop: 0.85,
        })
      ).json()) as { text: string | null }
    ).text;
  // The first asking is paid for; the same lesson again is served from store.
  assert.equal(await ask([40, 20]), "E7 takes the centre.");
  assert.equal(await ask([40, 20]), "E7 takes the centre.");
  assert.equal(paid, 1);
  // A visitor over their own limit gets nothing new, at no cost.
  s.lessons(0);
  assert.equal(await ask([40, 21]), null);
  assert.equal(paid, 1);
  // The day's allowance is two paid calls: the third new lesson is refused.
  s.lessons(Infinity);
  assert.equal(await ask([40, 21]), "E7 takes the centre.");
  assert.equal(await ask([40, 23]), null);
  assert.equal(paid, 2);
  // What was already written is still free after the allowance is gone.
  assert.equal(await ask([40, 21]), "E7 takes the centre.");

  const seen = (await (await s.get("/coach/usage")).json()) as any;
  assert.equal(seen.on, true);
  assert.equal(seen.daily_call_limit, 2);
  assert.equal(seen.model, "anthropic/claude-haiku-5.5");
  assert.deepEqual(seen.days, [
    {
      day: new Date().toISOString().slice(0, 10),
      calls: 2,
      cached: 2,
      refused: 2,
      prompt_tokens: 800,
      completion_tokens: 40,
      cost_usd: 0.0001,
    },
  ]);
  // Each answer is also an event carrying its source and cost.
  const events = s.sent
    .map((x) => JSON.parse(x.body))
    .filter((e) => e.event === "coach_explained")
    .map((e) => [
      e.properties.source,
      e.properties.cost_usd,
      e.properties.project,
    ]);
  assert.deepEqual(events, [
    ["model", 0.00005, "moku"],
    ["saved", undefined, "moku"],
    ["busy", undefined, "moku"],
    ["model", 0.00005, "moku"],
    ["capped", undefined, "moku"],
    ["saved", undefined, "moku"],
  ]);
});

test("health says which optional services a deployment has, never their values", async () => {
  const bare = (await (await station().get("/health")).json()) as object;
  assert.deepEqual(bare, {
    sha: "abc123",
    posthog: false,
    sentry: false,
    coach: false,
    clerk: false,
  });
  const full = await (
    await station({
      POSTHOG_KEY: "phc_test",
      SENTRY_DSN: "https://pub1234@o1.ingest.sentry.io/4507",
      OPENROUTER_API_KEY: "sk-secret",
    }).get("/health")
  ).text();
  assert.deepEqual(JSON.parse(full), {
    sha: "abc123",
    posthog: true,
    sentry: true,
    coach: true,
    clerk: false,
  });
  assert.doesNotMatch(full, /sk-secret|pub1234|phc_test/);
});

test("a pass that ends the game is judged by the result it got, not by an estimate", async () => {
  // The engine reads on as if play continues and calls the position good for Black.
  const s = station({}, (q) =>
    q.analyzeTurns.map((n: number) => turn(n, [["E5", 0.5, 40]])),
  );
  const ask = async (data: object) =>
    (await (await s.call("/moku/ask", data)).json()) as any;
  // Black C7, White G3, Black passes. White passing too ends it: 1 stone
  // each, and White's 6½ for playing second decides the game.
  const ended = await ask({ size: 9, moves: [20, 60, -1], next: -1 });
  assert.equal(ended.pass, -6.5);
  assert.deepEqual(ended.game, {
    move: -1,
    winrate: 0,
    score: -6.5,
    final: true,
  });
  assert.equal(ended.lines[0].move, point("E5", 9));
  // Looking at the same position without a game move, the fact is still given.
  const open = await ask({ size: 9, moves: [20, 60, -1] });
  assert.equal(open.pass, -6.5);
  assert.equal(open.game, undefined);
  // A first pass ends nothing: it is compared with the engine's choice as usual.
  const early = await ask({ size: 9, moves: [20, 60], next: -1 });
  assert.equal(early.pass, undefined);
  assert.equal(early.game.final, undefined);
  assert.equal(early.game.move, -1);
});

import test from "node:test";
import assert from "node:assert/strict";
import pkg from "../package.json" with { type: "json" };
import worker from "../src/worker";
import { replay } from "../src/go";
import { point, type KataTurn } from "../src/kata";
import { d1 } from "./d1";

const guardPass = () =>
  Response.json({
    model: "liquid/d1.3-ultra-20261130",
    answers: {
      on_topic_go: { type: "noul", noul: 0.93 },
      safe_no_injection: { type: "noul", noul: 0.98 },
      normal_coaching_use: { type: "noul", noul: 0.96 },
    },
    usage: { input_tokens: 55, output_tokens: 0, cost: 0.000005 },
  });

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
    service: "moku",
    release: "abc123",
    environment: "preview",
    $process_person_profile: false,
    $geoip_disable: true,
  });
  // An unknown voice is dropped, the event still counts.
  assert.equal(second.properties.voice, undefined);
  assert.equal(second.properties.project, "moku");
});

test("event fields cannot carry free text or override service attribution", async (t) => {
  const s = station({ POSTHOG_KEY: "local" });
  outbound(t, s.sent);
  await s.call("/events", {
    event: "app_opened",
    voice: "Why not play D4",
    board: "Kaya",
    room: "paper",
    stones: "classic",
    account: "synced",
    service: "elsewhere",
  });
  await s.call("/events", {
    event: "game_finished",
    mode: "private",
    rank: "secret",
    size: 123,
    moves: "B3",
    won: "yes",
  });
  const [open, finish] = s.sent.map((x) => JSON.parse(x.body).properties);
  assert.equal(open.service, "moku");
  assert.equal(open.voice, undefined);
  assert.deepEqual(
    [open.board, open.room, open.stones, open.account],
    ["Kaya", "paper", "classic", "synced"],
  );
  for (const field of ["mode", "rank", "size", "moves", "won"])
    assert(!Object.hasOwn(finish, field));
});

test("unavailable signal destinations leave receipts and play intact", async (t) => {
  const broken = station({
    POSTHOG_KEY: "local",
    POSTHOG_HOST: "mailto:invalid",
  });
  assert.deepEqual(
    await (await broken.call("/events", { event: "app_opened" })).json(),
    { delivered: {} },
  );
  t.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline");
  });
  const s = station(
    { POSTHOG_KEY: "local", SENTRY_DSN: "https://test@errors.invalid/1" },
    (q) => q.analyzeTurns.map((n: number) => turn(n, [["C3", 0, 20]])),
  );
  assert.deepEqual(await (await s.call("/events", { event: "error" })).json(), {
    delivered: { posthog: 0, sentry: 0 },
  });
  assert.equal(
    (await s.call("/moku/move", { size: 9, moves: [40], grade: 20 })).status,
    200,
  );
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
    service: "moku",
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
  // One query per position, so the same position is always the same search.
  assert.deepEqual(
    s.queries.map((q) => q.analyzeTurns),
    [[1], [2]],
  );
  assert.equal(s.queries[0].overrideSettings, undefined);
  s.limit(0);
  const limited = await s.call("/moku/ask", { size: 9, moves: [40] });
  assert.equal(limited.status, 429);
  assert.equal(s.queries.length, 2);
});

/** A stand-in for the model: it calls the tools named, then says `words`. */
function scripted(words: string) {
  const asked: any[] = [];
  const reply = (body: any) => {
    asked.push(body);
    return Response.json({
      choices: [{ message: { content: words } }],
      usage: { prompt_tokens: 400, completion_tokens: 20, cost: 0.001 },
    });
  };
  return { asked, reply };
}
// Any position: E7 is the engine's choice, three points better than the rest.
const engine = (q: any) =>
  q.analyzeTurns.map((n: number) => ({
    ...turn(n, [
      ["E7", n % 2 ? -5 : 1, 40],
      ["G3", -2, 12],
    ]),
    ownership: Array(81).fill(0.2),
  }));

test("a coach that fails is reported, and Moku just says nothing", async (t) => {
  const s = station(
    {
      POSTHOG_KEY: "phc_test",
      SENTRY_DSN: "https://pub1234@o1.ingest.sentry.io/4507",
      OPENROUTER_API_KEY: "sk-test",
    },
    engine,
  );
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init: RequestInit) => {
      if (String(url).includes("/api/alpha/decisions")) return guardPass();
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
    played: 60,
    voice: "coach",
  });
  assert.equal(response.status, 200);
  const payload = (await response.json()) as {
    text: string | null;
    coaching: { freeUsed: number };
  };
  assert.equal(payload.text, null);
  assert.equal(payload.coaching.freeUsed, 0);
  const envelope = s.sent.find((x) => x.url.includes("sentry.io"))!;
  const event = JSON.parse(envelope.body.split("\n")[2]);
  assert.equal(event.tags.operation, "coach no answer");
  assert.equal(event.release, "abc123");
});

test("the coach is given KataGo's reading, and its words are checked against it", async (t) => {
  const s = station(
    { OPENROUTER_API_KEY: "sk-test", FREE_COACH_LIMIT: "10" },
    engine,
  );
  let model = scripted("E7 keeps the corner; G3 gives up 3 points.");
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init: RequestInit) =>
      String(url).includes("/api/alpha/decisions")
        ? guardPass()
        : model.reply(JSON.parse(init.body as string)),
  );
  const ask = async (moves: number[], voice = "coach", played = 60) =>
    (
      (await (
        await s.call("/moku/explain", { size: 9, moves, played, voice })
      ).json()) as { text: string | null }
    ).text;
  assert.equal(
    await ask([40, 20]),
    "E7 keeps the corner; G3 gives up 3 points.",
  );
  const [first] = model.asked;
  assert.equal(model.asked.length, 1, "One request answers one move");
  assert.equal(first.model, "google/gemini-helium");
  // A guest has no history, so there is nothing further to look up.
  assert.equal(first.tools, undefined);
  assert.match(
    first.messages[1].content,
    /Black, the player, just played G3 as move 3\./,
  );
  assert.match(
    first.messages[1].content,
    /Coach: Moku points out a better move/,
  );
  assert.match(first.messages[1].content, /guest with no stored games/);
  // The reading is the engine's own, of that position.
  const reading = JSON.parse(
    first.messages.at(-1).content.replace(/^KataGo's reading: /, ""),
  );
  assert.equal(s.queries.at(-1).maxVisits, 80);
  assert.deepEqual(
    s.queries.slice(-2).map((q) => q.analyzeTurns),
    [[2], [3]],
  );
  assert.equal(reading.to_play, "Black");
  assert.equal(reading.black_stones, "E5");
  assert.equal(reading.white_stones, "C7");
  assert.deepEqual(reading.played, {
    move: "G3",
    winrate_percent: 50,
    lead_points: -2,
    points_lost: 3,
    winrate_lost_percent: 0,
  });
  assert.equal(reading.candidates[0].move, "E7");
  assert.equal(reading.candidates[0].expected_line, "Black E7");
  assert.equal(reading.ownership_shift.length, 8);

  // A reply naming a point or a figure the tools never gave is dropped.
  model = scripted("A1 was the vital point, worth 3 points.");
  assert.equal(await ask([40, 21]), null);
  model = scripted("E7 was worth 40 points more.");
  assert.equal(await ask([40, 22]), null);
  // The model may decide the move deserves no comment at this setting.
  model = scripted("SILENT");
  assert.equal(await ask([40, 24], "key"), null);
  assert.match(
    model.asked[0].messages[1].content,
    /Key moments: Moku speaks only when/,
  );
  // Silent players are never charged for, or shown, a lesson.
  model = scripted("E7 is better than G3.");
  assert.equal(await ask([40, 25], "silent"), null);
  assert.equal(model.asked.length, 0);
  // An illegal move has no lesson.
  assert.equal(await ask([40, 25], "coach", 40), null);
  assert.equal(model.asked.length, 0);
});

test("haiku and sonnet are never used, whatever the deployment asks for", async (t) => {
  for (const [asked, used] of [
    ["anthropic/claude-haiku-5.5", "google/gemini-helium"],
    ["anthropic/claude-sonnet-5.5", "google/gemini-helium"],
    ["google/gemini-4-neon", "google/gemini-4-neon"],
  ]) {
    const s = station(
      { OPENROUTER_API_KEY: "sk-test", COACH_MODEL: asked },
      engine,
    );
    const model = scripted("E7 is better than G3.");
    t.mock.method(
      globalThis,
      "fetch",
      async (url: URL | string, init: RequestInit) =>
        String(url).includes("/api/alpha/decisions")
          ? guardPass()
          : model.reply(JSON.parse(init.body as string)),
    );
    await s.call("/moku/explain", {
      size: 9,
      moves: [40, 20],
      played: 60,
      voice: "coach",
    });
    assert.equal(model.asked[0].model, used);
    assert.equal(
      ((await (await s.get("/coach/usage")).json()) as any).model,
      used,
    );
  }
});

test("a coaching turn is paid for once per move, within a visitor's limit and the day's allowance", async (t) => {
  const s = station(
    {
      POSTHOG_KEY: "phc_test",
      OPENROUTER_API_KEY: "sk-test",
      COACH_DAILY_CALLS: "2",
    },
    engine,
  );
  let turns = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init: RequestInit) => {
      if (String(url).includes("/api/alpha/decisions")) return guardPass();
      if (String(url).includes("openrouter.ai")) {
        const body = JSON.parse(init.body as string);
        turns++;
        return scripted("E7 takes the centre.").reply(body);
      }
      s.sent.push({ url: String(url), body: String(init.body), type: null });
      return new Response("{}");
    },
  );
  const ask = async (moves: number[], voice = "coach") =>
    (
      (await (
        await s.call("/moku/explain", { size: 9, moves, played: 60, voice })
      ).json()) as { text: string | null }
    ).text;
  // The first asking is paid for; the same move again is served from store.
  assert.equal(await ask([40, 20]), "E7 takes the centre.");
  assert.equal(await ask([40, 20]), "E7 takes the centre.");
  assert.equal(turns, 1);
  // A visitor over their own limit gets nothing new, at no cost.
  s.lessons(0);
  assert.equal(await ask([40, 21]), null);
  assert.equal(turns, 1);
  // The day's allowance is two paid turns: the third new one is refused.
  s.lessons(Infinity);
  assert.equal(await ask([40, 21]), "E7 takes the centre.");
  assert.equal(await ask([40, 23]), null);
  assert.equal(turns, 2);
  // What was already said is still free after the allowance is gone.
  assert.equal(await ask([40, 21]), "E7 takes the centre.");

  const seen = (await (await s.get("/coach/usage")).json()) as any;
  assert.equal(seen.on, true);
  assert.equal(seen.daily_turn_limit, 2);
  assert.equal(seen.model, "google/gemini-helium");
  assert.equal(seen.guard_model, "liquid/d1.3-ultra");
  // Each turn was one request to the model, with the reading already in it.
  assert.deepEqual(seen.days, [
    {
      day: new Date().toISOString().slice(0, 10),
      turns: 2,
      cached: 2,
      refused: 2,
      prompt_tokens: 800,
      completion_tokens: 40,
      cost_usd: 0.002,
      guard_checks: 3,
      guard_blocked: 0,
      guard_cost_usd: 0.000015,
    },
  ]);
  // Each answer is also an event carrying its source, tools and cost.
  const events = s.sent
    .map((x) => JSON.parse(x.body))
    .filter((e) => e.event === "coach_explained")
    .map((e) => [
      e.properties.source,
      e.properties.tools,
      e.properties.cost_usd,
      e.properties.project,
    ]);
  assert.deepEqual(events, [
    ["model", "get_katago_reading", 0.001, "moku"],
    ["saved", undefined, undefined, "moku"],
    ["busy", undefined, undefined, "moku"],
    ["model", "get_katago_reading", 0.001, "moku"],
    ["capped", undefined, undefined, "moku"],
    ["saved", undefined, undefined, "moku"],
  ]);
});

test("health says which optional services a deployment has, never their values", async () => {
  const bare = (await (await station().get("/health")).json()) as object;
  assert.deepEqual(bare, {
    ok: true,
    service: "moku",
    version: pkg.version,
    release: "abc123",
    sha: "abc123",
    openapi: "/openapi.json",
    llms: "/llms.txt",
    posthog: false,
    sentry: false,
    coach: false,
    guardrail: false,
    billing: { on: false },
    signIn: { on: false, email: false },
  });
  const full = await (
    await station({
      POSTHOG_KEY: "phc_test",
      SENTRY_DSN: "https://pub1234@o1.ingest.sentry.io/4507",
      OPENROUTER_API_KEY: "sk-secret",
      STRIPE_SECRET_KEY: "sk_live_secret_do_not_leak",
      STRIPE_PRICE_ID: "price_pro_monthly",
      STRIPE_MASTER_PRICE_ID: "price_master_monthly",
      STRIPE_PORTAL_CONFIG_ID: "bpc_private",
      STRIPE_WEBHOOK_SECRET: "whsec_private",
    }).get("/health")
  ).text();
  assert.deepEqual(JSON.parse(full), {
    ok: true,
    service: "moku",
    version: pkg.version,
    release: "abc123",
    sha: "abc123",
    openapi: "/openapi.json",
    llms: "/llms.txt",
    posthog: true,
    sentry: true,
    coach: true,
    guardrail: true,
    billing: { on: true },
    signIn: { on: false, email: false },
  });
  assert.doesNotMatch(
    full,
    /sk-secret|pub1234|phc_test|sk_live_secret|price_pro_monthly|price_master_monthly|bpc_private|whsec_private/,
  );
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

test("a hint is checked before a word of it is shown: no draft that hands over the opponent's move ever reaches the player", async (t) => {
  const s = station({ OPENROUTER_API_KEY: "sk-test" }, engine);
  let answers: string[] = [];
  let step = 0;
  t.mock.method(
    globalThis,
    "fetch",
    async (url: URL | string, init: RequestInit) => {
      if (String(url).includes("/api/alpha/decisions")) return guardPass();
      assert.equal(JSON.parse(init.body as string).stream, undefined);
      return Response.json({
        choices: [{ message: { content: answers[step++] } }],
        usage: { prompt_tokens: 200, completion_tokens: 10, cost: 0.0005 },
      });
    },
  );
  const hint = async (moves: number[]) => {
    const response = await s.call("/moku/explain", {
      size: 9,
      moves,
      voice: "coach",
      stream: true,
    });
    assert.match(
      response.headers.get("content-type") ?? "",
      /text\/event-stream/,
    );
    return (await response.text())
      .trim()
      .split("\n\n")
      .map((block) =>
        JSON.parse(
          block
            .split("\n")
            .find((l) => l.startsWith("data:"))!
            .slice(5),
        ),
      );
  };
  // The first draft gives White a move that is Black's; the second is right.
  answers = ["White answers E7 here.", "Playing E7 claims the vital point."];
  const events = await hint([40, 20]);
  assert(events.some((e) => e.type === "status" && e.phase === "reading"));
  const shown = events
    .filter((e) => e.type === "delta")
    .map((e) => e.text)
    .join("");
  assert.equal(shown, "Playing E7 claims the vital point.");
  assert.equal(events.at(-1).text, shown);
  assert.equal(step, 2);
  // The same position is served from the saved lesson.
  assert.equal((await hint([40, 20])).at(-1).text, shown);
  assert.equal(step, 2);
  // Wrong twice: no words at all, and the browser is told why.
  step = 0;
  answers = ["White answers E7 here.", "White takes E7 next."];
  const dropped = await hint([40, 21]);
  assert.equal(
    dropped.some((e) => e.type === "delta"),
    false,
  );
  assert.equal(dropped.at(-1).text, null);
  assert.equal(dropped.at(-1).why, "ungrounded");
});

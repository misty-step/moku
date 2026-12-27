import pkg from "../package.json" with { type: "json" };
import { discussion, extend } from "./branch";
import { exercises, habits } from "./habits";
import { color, finished, points } from "./study";
import { gameReview } from "./review";
import { point as vertexName } from "./geometry";
import {
  komi as defaultKomi,
  initial,
  play,
  replay,
  score,
  validRules,
} from "./go";
import { openApiDocument } from "./openapi";
import { llmsText } from "./llms";
import { handlePuzzles, legalState, parseMove } from "./puzzlesApi";
import { checkpoint, saveCheckpoint } from "./checkpoint";
import * as accounts from "./accounts";
import {
  billingOn,
  minuteLimit,
  checkCoachingAccess,
  coachingStatus,
  confirmCheckoutSession,
  openCheckout,
  createPortalSession,
  getSubscription,
  handleStripeWebhook,
  hashIp,
  needsPortal,
  reconcileSubscription,
  recordCoachingUse,
  recordMinuteAttempt,
  type BillingEnv,
} from "./billing";
import {
  isKeyMoment,
  choose,
  point,
  query,
  reading,
  verdict,
  type KataTurn,
} from "./kata";
import { opponent } from "./rank";
import {
  historyTools,
  katagoHintReading,
  katagoReading,
  recordGuardrail,
  teach,
  usage,
  type Coach,
  type CoachEvent,
  type Turn,
  type Voice,
} from "./coach";
import { guardCoachingRequest } from "./guard";
import { address, auth, scopes, signIn, type Auth, type AuthEnv } from "./auth";
import { v1 } from "./api";
import { unpack } from "./record";
import { browserEvent, capture, failure, type Signals } from "./telemetry";
import type { Color, Game, Position, Size, Stored } from "./types";
export { Engine } from "./engine";

interface Env extends Signals, Coach, AuthEnv, BillingEnv {
  ASSETS: Fetcher;
  MATCHES: DurableObjectNamespace;
  ENGINE: DurableObjectNamespace;
  LIMIT: RateLimit;
  COACH_LIMIT: RateLimit;
  /** The public address, when it differs from the one requests arrive on. */
  ORIGIN?: string;
}

// One Better Auth instance per database and public address, kept while the
// isolate lives.
const auths = new WeakMap<D1Database, Map<string, Auth>>();
function authFor(request: Request, env: Env) {
  const arrives = new URL(request.url).origin;
  const origin = env.ORIGIN || arrives;
  let known = auths.get(env.DB);
  if (!known) auths.set(env.DB, (known = new Map()));
  let made = known.get(origin + arrives);
  if (!made) known.set(origin + arrives, (made = auth(env, origin, arrives)));
  return made;
}

function json(data: unknown, status = 200) {
  return Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });
}

function error(message: string, status = 400) {
  return json({ error: message }, status);
}

async function rawText(request: Request, cap: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const buffer = new Uint8Array(cap);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new TextDecoder().decode(buffer.subarray(0, length));
    if (length + value.length > buffer.length) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, length);
    length += value.length;
  }
}

// A proxy may stream a small POST without a Content-Length header. Cap the
// bytes we actually read rather than trusting (or requiring) that header.
async function body(request: Request, cap: number) {
  const text = await rawText(request, cap);
  if (text === null) return null;
  return text ? (JSON.parse(text) as unknown) : undefined;
}
// `bare` allows a request with nothing in it, such as "give me a code".
const record = async (request: Request, cap: number, bare = false) => {
  const data = await body(request, cap).catch(() => null);
  if (data === undefined && bare) return {};
  return data && typeof data === "object" && !Array.isArray(data)
    ? (data as Record<string, unknown>)
    : null;
};

// A browser key costs nothing to mint, so the costly and guessable routes are
// limited by network address where Cloudflare provides one.
async function allowed(
  request: Request,
  env: Env,
  what: string,
  seat = "",
  limit = env.LIMIT,
) {
  const who = request.headers.get("cf-connecting-ip") ?? seat;
  return (await limit.limit({ key: what + ":" + who })).success;
}

function position(data: Record<string, unknown>): Position | null {
  const { size, moves, handicap, komi } = data as {
    size: Size;
    moves: number[];
    handicap?: number;
    komi?: number;
  };
  if (
    ![9, 13, 19].includes(size) ||
    !Array.isArray(moves) ||
    moves.length > 800 ||
    !validRules(handicap, komi)
  )
    return null;
  try {
    return replay(size, moves, { handicap, komi });
  } catch {
    return null;
  }
}

// A first-party cookie remembers only the original quota bucket when local
// storage is cleared. Never use this value for auth, game seats or history.
function quotaSeat(request: Request, seat: string) {
  return (
    request.headers
      .get("cookie")
      ?.match(/(?:^|;\s*)__Host-moku-trial=([a-zA-Z0-9+/]{43}=)(?:;|$)/)?.[1] ??
    seat
  );
}

/** Moku's moves and readings. Every answer here comes from the KataGo container. */
async function moku(
  action: string,
  request: Request,
  env: Env,
  ctx: ExecutionContext,
  seat: string,
) {
  const engine = env.ENGINE.getByName("moku");
  if (action === "wake")
    return engine.fetch("https://engine/wake", { method: "POST" });
  const analyze = async (q: object) => {
    const response = await engine.fetch("https://engine/analyze", {
      method: "POST",
      body: JSON.stringify(q),
    });
    if (!response.ok) throw new Error("Engine answered " + response.status);
    return (await response.json()) as KataTurn[];
  };
  if (!["move", "ask", "score", "explain", "follow"].includes(action))
    return error("Not found.", 404);
  if (
    !(await allowed(
      request,
      env,
      action === "explain" || action === "follow" ? "lessons" : "moku",
      seat,
    ))
  )
    return error("Moku needs a moment to catch up. Try again shortly.", 429);
  const data = await record(request, 8192);
  const pos = data && position(data);
  if (!pos) return error("That position can’t be read.");
  const { size, moves } = pos;
  const n = moves.length;
  // The one reading of a position. The panel, the hint, review and the coach
  // all send this same query, which the engine answers once and remembers, so
  // they cannot name different best moves.
  const canonical = async (line: number[]) => {
    const [turn] = await analyze(
      query(size, line, {
        turns: [line.length],
        visits: 80,
        ownership: true,
        rules: pos,
      }),
    );
    return turn;
  };
  // A remembered browser seat is not a paid entitlement.
  const signedInAccount = async () =>
    signIn(env).on
      ? ((
          await authFor(request, env).api.getSession({
            headers: request.headers,
          })
        )?.user.id ?? null)
      : null;
  if (action === "explain") {
    // Either a played move in review/solo, or a live Ask Moku hint on the
    // current position when `played` is omitted.
    const isHint = data.played === undefined || data.played === null;
    const played = isHint ? undefined : (data.played as number);
    let voice = (isHint ? "coach" : data.voice) as Voice;
    const wantsStream =
      data.stream === true ||
      (request.headers.get("accept") ?? "").includes("text/event-stream");
    if (
      (!isHint && (!["key", "coach"].includes(voice) || !play(pos, played!))) ||
      (isHint && pos.passes >= 2)
    ) {
      if (wantsStream) {
        return new Response(
          `event: done\ndata: ${JSON.stringify({ type: "done", text: null })}\n\n`,
          {
            headers: {
              "content-type": "text/event-stream; charset=utf-8",
              "cache-control": "no-store",
            },
          },
        );
      }
      return json({ text: null });
    }
    const account = await signedInAccount();
    const ipHash = await hashIp(request.headers.get("cf-connecting-ip"));
    const identity = { account, seat: quotaSeat(request, seat), ipHash };
    const passive = !isHint && data.passive === true;
    const access = passive
      ? await checkCoachingAccess(env, env.DB, identity)
      : null;
    if (access) {
      const { status } = access;
      if (!access.allowed || status.plan === "free")
        return json({ text: null, coaching: status });
      if (status.plan !== "master" || status.steppedDown) voice = "key";
      if (voice === "key") {
        // Reuse the move-selection read. Never trust a client-supplied swing.
        const grade = opponent(Number.isFinite(data.grade) ? +data.grade! : 25);
        const [before, after] = await analyze(
          query(size, [...moves, played!], {
            turns: [n, n + 1],
            visits: 32,
            grade,
            rules: pos,
          }),
        );
        const swing =
          before && after && verdict(before, after, played!, size, pos.turn);
        if (!swing || !isKeyMoment(swing))
          return json({ text: null, coaching: status });
      }
    }
    const prior =
      !isHint && account
        ? (await accounts.games(env.DB, account))
            .filter((g) => g.id !== data.game)
            .map(unpack)
            .filter(
              (g): g is Game =>
                !!g &&
                finished(g) &&
                (g.mode === "solo" || (g.mode !== "local" && !!g.online?.me)),
            )
        : [];
    const past = prior.length >= 3 ? prior : [];
    // The coach's tools. The reading is the same query Ask Moku makes, so
    // both show the player one set of numbers.
    let read: Promise<unknown> | undefined;
    const tools = {
      get_katago_reading: () =>
        (read ??= isHint
          ? canonical(moves).then((turn) => katagoHintReading(pos, turn))
          : Promise.all([
              canonical(moves),
              canonical([...moves, played!]),
            ]).then(([before, after]) =>
              katagoReading(pos, played!, before, after),
            )),
      ...(isHint ? {} : historyTools(past)),
    };
    // A saved lesson is reused only while the engine still recommends the
    // move it was written about.
    const basis = env.OPENROUTER_API_KEY
      ? reading(await canonical(moves), size).lines[0]?.move
      : undefined;
    let activePlan: "free" | "pro" | "master" = "free";
    const teachOptions = {
      basis,
      identity,
      grade: typeof data.level === "number" ? data.level : undefined,
      access: async () => {
        const res = await checkCoachingAccess(env, env.DB, identity);
        activePlan = res.status.plan;
        if (
          passive &&
          (activePlan === "free" ||
            (voice === "coach" &&
              (activePlan !== "master" || res.status.steppedDown)))
        )
          return { ...res, allowed: false, code: "fair_use" as const };
        const minuteCount = res.allowed
          ? await recordMinuteAttempt(env.DB, identity)
          : res.requestsLastMinute;
        return {
          allowed: res.allowed,
          code: res.code,
          message: res.message,
          resetAt: res.resetAt,
          requestsLastMinute: minuteCount,
          requestsToday: res.requestsToday,
        };
      },
      paid: () => activePlan !== "free",
      onConsume: (turn: Turn) =>
        recordCoachingUse(
          env.DB,
          identity,
          activePlan,
          Date.now(),
          turn,
          passive && voice === "coach",
        ),
      onGuard: (guard: {
        allowed: boolean;
        reason?: string;
        model: string;
        cost: number;
        ms: number;
      }) =>
        void capture(env, ctx, "coach_guardrail", {
          runtime: "worker",
          kind: isHint ? "hint" : "move_explain",
          allowed: guard.allowed,
          reason: guard.reason,
          model: guard.model,
          cost_usd: guard.cost,
          ms: guard.ms,
        }),
      snapshot: async () =>
        (await coachingStatus(env, env.DB, identity)).status,
    };
    const logLesson = (lesson: Awaited<ReturnType<typeof teach>>) => {
      if (lesson.source !== "off")
        void capture(env, ctx, "coach_explained", {
          runtime: "worker",
          source: lesson.source,
          spoke: !!lesson.text,
          outcome: lesson.turn?.why ?? lesson.code,
          tools: lesson.turn?.calls.join(" "),
          requests: lesson.turn?.requests,
          ms: lesson.turn?.ms,
          prompt_tokens: lesson.turn?.spent.prompt_tokens,
          completion_tokens: lesson.turn?.spent.completion_tokens,
          cost_usd: lesson.turn?.spent.cost,
        });
    };
    if (wantsStream) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const emit = (ev: CoachEvent) => {
            try {
              controller.enqueue(
                encoder.encode(
                  `event: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`,
                ),
              );
            } catch {
              /* Client closed the stream early. */
            }
          };
          try {
            const lesson = await teach(
              env,
              env.DB,
              pos,
              played,
              voice,
              account,
              tools,
              past.length,
              () => allowed(request, env, "coach", seat, env.COACH_LIMIT),
              fetch,
              (why) => void failure(env, ctx, "coach " + why, new Error(why)),
              emit,
              undefined,
              teachOptions,
            );
            logLesson(lesson);
          } catch (e) {
            void failure(env, ctx, "coach stream", e);
            emit({ type: "done", text: null, why: "unreachable" });
          } finally {
            try {
              controller.close();
            } catch {
              /* Already closed. */
            }
          }
        },
      });
      return new Response(stream, {
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
    const lesson = await teach(
      env,
      env.DB,
      pos,
      played,
      voice,
      account,
      tools,
      past.length,
      () => allowed(request, env, "coach", seat, env.COACH_LIMIT),
      fetch,
      (why) => void failure(env, ctx, "coach " + why, new Error(why)),
      undefined,
      undefined,
      teachOptions,
    );
    logLesson(lesson);
    const updatedCoaching = (await coachingStatus(env, env.DB, identity))
      .status;
    return json({
      text: lesson.text,
      ...(lesson.code
        ? {
            code: lesson.code,
            notice: lesson.notice,
            resetAt: lesson.resetAt,
          }
        : {}),
      coaching: updatedCoaching,
    });
  }
  const review = action === "follow" && data.gameSoFar === true;
  if (pos.passes >= 2 && !review && action !== "score")
    return error("This game is over.", 409);
  const started = Date.now();
  try {
    if (action === "score") {
      if (pos.passes !== 2) return error("Both players must pass first.");
      // Same board and side to move, without KataGo's terminal pass state.
      const [turn] = await analyze(
        query(size, moves.slice(0, -2), {
          turns: [n - 2],
          visits: 80,
          ownership: true,
          rules: pos,
        }),
      );
      if (turn?.turnNumber !== n - 2 || !turn.ownership)
        throw new Error("Missing ownership");
      return json({ ownership: turn.ownership });
    }
    if (action === "follow") {
      const { question, recommended, played, selected } = data as {
        question: string;
        recommended: number;
        played?: number;
        selected: number[];
      };
      if (review && n < 3) return error("Play at least three moves first.");
      if (
        !review &&
        (typeof question !== "string" ||
          !question.trim() ||
          question.length > 180 ||
          !play(pos, recommended) ||
          (played !== undefined && !play(pos, played)) ||
          !Array.isArray(selected) ||
          selected.length > 8 ||
          !extend(pos, selected))
      )
        return error("Check the moves and ask a short question.");
      if (
        data.direct !== undefined &&
        (!Array.isArray(data.direct) ||
          data.direct.length > 5 ||
          !data.direct.every((v) => typeof v === "string" && v.length <= 4))
      )
        return error("Enter up to five moves.");
      if (!env.OPENROUTER_API_KEY)
        return error(
          "The coach is unavailable right now. Try again later.",
          503,
        );
      if (!(await allowed(request, env, "coach", seat, env.COACH_LIMIT)))
        return error("Too many questions. Try again in a minute.", 429);

      const account = await signedInAccount();
      const ipHash = await hashIp(request.headers.get("cf-connecting-ip"));
      const identity = { account, seat: quotaSeat(request, seat), ipHash };
      const access = await checkCoachingAccess(env, env.DB, identity);
      if (review && access.status.plan === "free") {
        return json(
          {
            error:
              "Game coaching is available with Moku Pro or Master. Board reads stay free.",
            code: "paywall",
            coaching: access.status,
          },
          402,
        );
      }
      if (!access.allowed) {
        return json(
          {
            error: access.message,
            code: access.code,
            resetAt: access.resetAt,
            coaching: access.status,
          },
          access.code === "paywall" ? 402 : 429,
        );
      }

      const previous =
        !review && typeof data.previous === "string"
          ? data.previous.slice(0, 180)
          : undefined;
      const requestsLastMinute = await recordMinuteAttempt(env.DB, identity);
      if (requestsLastMinute > minuteLimit)
        return error("Too many questions. Try again in a minute.", 429);
      const guard = await guardCoachingRequest(
        env,
        {
          kind: "follow",
          boardSize: pos.size,
          moveCount: pos.moves.length,
          question: review
            ? "Which moves changed this Go game most, and what should I learn from them?"
            : question.trim(),
          previousQuestion: previous,
          requestsLastMinute,
          requestsToday: access.requestsToday,
        },
        fetch,
      );
      await recordGuardrail(env.DB, guard);
      void capture(env, ctx, "coach_guardrail", {
        runtime: "worker",
        kind: "follow",
        allowed: guard.allowed,
        reason: guard.reason,
        model: guard.model,
        cost_usd: guard.cost,
        ms: guard.ms,
      });
      if (!guard.allowed) {
        return json(
          {
            error: guard.message,
            code: guard.reason,
            coaching: access.status,
          },
          guard.reason === "abuse_loop"
            ? 429
            : guard.reason === "unavailable"
              ? 503
              : 422,
        );
      }

      const dialogue = review
        ? null
        : discussion(
            pos,
            question,
            recommended,
            played,
            selected,
            analyze,
            reading(await canonical(moves), size).lines,
          );
      const readAt = (ply: number) => canonical(moves.slice(0, ply));
      // A sequence entered without prose specifies the branch unambiguously.
      const direct = review
        ? undefined
        : ((data.direct as string[] | undefined) ??
          (/^(?:[a-z]\d+|pass)(?:[ ,]+(?:[a-z]\d+|pass))*$/i.test(
            question.trim(),
          )
            ? question.trim().split(/[ ,]+/)
            : undefined));
      const lesson = await teach(
        env,
        env.DB,
        pos,
        undefined,
        "coach",
        null,
        dialogue ? { compare_lines: dialogue.check } : {},
        0,
        async () => true,
        fetch,
        undefined,
        undefined,
        dialogue
          ? {
              context: { ...dialogue.context, previous_question: previous },
              direct,
            }
          : {
              review: await gameReview(
                pos,
                analyze,
                Array.isArray(data.dead) &&
                  data.dead.length <= size * size &&
                  data.dead.every(
                    (i) => Number.isInteger(i) && i >= 0 && i < size * size,
                  )
                  ? data.dead
                  : undefined,
                readAt,
              ),
            },
        {
          identity,
          preGuarded: true,
          access: async () => {
            const latest = await checkCoachingAccess(env, env.DB, identity);
            if (latest.status.plan !== access.status.plan)
              return {
                ...latest,
                allowed: false,
                code: "fair_use" as const,
                message: "Your plan changed. Please ask again.",
              };
            return latest;
          },
          paid: () => access.status.plan !== "free",
          onConsume: (turn) =>
            recordCoachingUse(
              env.DB,
              identity,
              access.status.plan,
              Date.now(),
              turn,
            ),
        },
      );
      if (lesson.notice)
        return json(
          {
            error: lesson.notice,
            code: lesson.code,
            resetAt: lesson.resetAt,
            coaching: (await coachingStatus(env, env.DB, identity)).status,
          },
          lesson.source === "paywall"
            ? 402
            : lesson.source === "capped"
              ? 503
              : 429,
        );
      const answer = dialogue?.answer();
      void capture(env, ctx, "coach_explained", {
        runtime: "worker",
        source: lesson.source,
        spoke: !!lesson.text,
        tools: lesson.turn?.calls.join(" "),
        ms: lesson.turn?.ms,
        requests: lesson.turn?.requests,
        cost_usd: lesson.turn?.spent.cost,
      });
      if (review && !lesson.text)
        return error(
          "Moku couldn’t verify a lesson from this game. Try again in a moment.",
          503,
        );
      if (!review && !answer) {
        if (lesson.source === "busy")
          return error("Too many questions. Try again in a minute.", 429);
        if (
          lesson.source === "off" ||
          lesson.source === "capped" ||
          lesson.turn?.why === "unreachable" ||
          lesson.turn?.why?.startsWith("answered ")
        )
          return error(
            "The coach is unavailable right now. Try again later.",
            503,
          );
        return error(
          "Which legal moves should I test? Enter the coordinates in order, starting with " +
            (pos.turn === 1 ? "Black" : "White") +
            ".",
        );
      }
      const updatedCoaching = (await coachingStatus(env, env.DB, identity))
        .status;
      return json({ ...answer, text: lesson.text, coaching: updatedCoaching });
    }
    if (action === "move") {
      const grade = opponent(Number.isFinite(data.grade) ? +data.grade! : 25);
      const turns = await analyze(
        query(size, moves, {
          turns: n ? [n - 1, n] : [0],
          visits: 32,
          grade,
          rules: pos,
        }),
      );
      const now = turns[turns.length - 1];
      let move = choose(now, size, pos.turn, grade, pos.passes);
      if (!play(pos, move))
        move = point(now.moveInfos[0]?.move ?? "pass", size);
      if (!play(pos, move)) move = -1;
      capture(env, ctx, "moku_moved", {
        runtime: "worker",
        size,
        grade: Math.round(grade),
        ms: Date.now() - started,
      });
      return json({
        move,
        you: n
          ? verdict(turns[0], now, moves[n - 1], size, (3 - pos.turn) as Color)
          : undefined,
      });
    }
    const next =
      Number.isInteger(data.next) && play(pos, data.next as number)
        ? (data.next as number)
        : undefined;
    const turns = await Promise.all([
      canonical(moves),
      ...(next === undefined ? [] : [canonical([...moves, next])]),
    ]);
    capture(env, ctx, "moku_read", {
      runtime: "worker",
      size,
      ms: Date.now() - started,
    });
    const read = reading(
      turns[0],
      size,
      next === undefined ? undefined : { move: next, turn: turns[1] },
    );
    // The engine reads on as if play continues. Under these rules a second
    // pass ends the game and counts the board as it stands, so say what that
    // would be, and judge a game-ending pass by the result it really got.
    if (pos.passes === 1) {
      const final = score(play(pos, -1)!);
      read.pass = final.black - final.white;
      if (read.game?.move === -1)
        read.game = {
          move: -1,
          winrate: read.pass > 0 ? 1 : 0,
          score: read.pass,
          final: true,
        };
    }
    return json(read);
  } catch (e) {
    if (action === "follow" && e instanceof RangeError) return error(e.message);
    failure(env, ctx, "engine " + action, e);
    return error("Moku can’t reach the engine right now. Try again.", 503);
  }
}

/** Who is signed in, their games across devices and their personal API keys. */
async function me(
  action: string,
  request: Request,
  env: Env,
  seat: string,
  linked: string | null,
) {
  const db = env.DB;
  const on = signIn(env);
  const better = on.on ? authFor(request, env) : null;
  const session = await better?.api.getSession({ headers: request.headers });
  const user = session?.user ?? null;
  // Remember that this browser is theirs, so friend games follow them.
  if (user && linked !== user.id) await accounts.bind(db, seat, user.id);
  if (!user && linked) await accounts.unbind(db, seat);
  const { method } = request;

  const params = new URL(request.url).searchParams;
  const revision = Number(params.get("puzzlesSince"));
  const puzzlesSince =
    Number.isSafeInteger(revision) && revision > 0 ? revision : 0;
  if (action === "" && method === "GET") {
    const since = Number(params.get("since")) || 0;
    const ipHash = await hashIp(request.headers.get("cf-connecting-ip"));
    const [passkeys, coaching, puzzles] = await Promise.all([
      user
        ? db
            .prepare('SELECT COUNT(*) AS n FROM "passkey" WHERE "userId" = ?')
            .bind(user.id)
            .first<{ n: number }>()
        : null,
      coachingStatus(env, db, {
        account: user?.id ?? null,
        seat: quotaSeat(request, seat),
        ipHash,
      }),
      user ? accounts.puzzles(db, user.id, puzzlesSince) : undefined,
    ]);
    const reply = json({
      puzzles,
      placement: user ? await checkpoint(db, user.id) : null,
      user: user && {
        id: user.id,
        email: address(user.email),
        since: new Date(user.createdAt).getTime(),
        passkeys: passkeys?.n ?? 0,
      },
      games: user ? await accounts.games(db, user.id, since) : undefined,
      coach: !!env.OPENROUTER_API_KEY,
      coaching: coaching.status,
      signIn: on,
    });
    if (!request.headers.get("cookie")?.includes("__Host-moku-trial="))
      reply.headers.append(
        "Set-Cookie",
        `__Host-moku-trial=${seat}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`,
      );
    return reply;
  }
  if (!user || !better) return error("Sign in first.", 401);
  const expected = request.headers.get("x-moku-account");
  if (expected && expected !== user.id)
    return error("Account changed. Reload this page.", 409);
  if (action === "/placement" && method === "PUT") {
    return (await saveCheckpoint(db, user.id, await record(request, 256)))
      ? json({ ok: true })
      : error("Invalid rank check.");
  }
  if (action === "/habits" && (method === "GET" || method === "POST")) {
    const report = await habits(db, user.id);
    // Inspecting evidence is free. Only an explicit request for a practice
    // question spends an Ask Moku reply, and only if a pattern repeats.
    if (method === "GET" || !report.patterns.length) return json(report);
    const anchor = report.patterns[0].examples[0];
    const row = await db
      .prepare(
        "SELECT record FROM games WHERE account=? AND id=? AND updated=?",
      )
      .bind(user.id, anchor.id, anchor.updated)
      .first<{ record: string }>();
    if (!row) return error("Your games changed. Open your habits again.", 409);
    const saved = JSON.parse(row.record) as Stored;
    const pos = replay(
      anchor.size,
      saved.pos.moves.slice(0, anchor.move - 1),
      saved.pos,
    );
    const identity = {
      account: user.id,
      seat: quotaSeat(request, seat),
      ipHash: await hashIp(request.headers.get("cf-connecting-ip")),
    };
    const choices = exercises(report);
    let plan: "free" | "pro" | "master" = "free";
    const lesson = await teach(
      env,
      db,
      pos,
      undefined,
      "coach",
      user.id,
      {},
      report.games,
      () => allowed(request, env, "coach", seat, env.COACH_LIMIT),
      fetch,
      undefined,
      undefined,
      {
        habits: choices,
        context: {
          question:
            "Which move should I study to improve my Go openings, liberties or territory?",
        },
      },
      {
        identity,
        access: async () => {
          const access = await checkCoachingAccess(env, db, identity);
          plan = access.status.plan;
          if (access.allowed)
            access.requestsLastMinute = await recordMinuteAttempt(db, identity);
          return access;
        },
        paid: () => plan !== "free",
        onConsume: (turn) =>
          recordCoachingUse(db, identity, plan, Date.now(), turn),
      },
    );
    report.coaching = (await coachingStatus(env, db, identity)).status;
    const choice = lesson.text && choices[Number(lesson.turn?.raw) - 1];
    if (choice) {
      report.focus = choice.focus;
      report.practice = choice.practice;
    } else {
      report.notice =
        lesson.notice ??
        (lesson.source === "busy"
          ? "Too many questions. Try again in a minute."
          : "Moku couldn’t choose a practice question just now. Your game records are still here.");
    }
    return json(report);
  }
  if (action === "/puzzles" && method === "PUT") {
    if (!expected) return error("Missing account.");
    const data = await record(request, 128_000);
    if (!(await accounts.storePuzzles(db, user.id, data?.results)))
      return error("Invalid puzzle progress.");
    return json(await accounts.puzzles(db, user.id, puzzlesSince));
  }
  if (action === "/games" && method === "PUT") {
    const data = await record(request, 600_000);
    if (!data) return error("Invalid request.");
    const games = Array.isArray(data.games) ? data.games.slice(0, 400) : [];
    await accounts.store(db, user.id, games);
    return json({ ok: true });
  }
  if (action === "/leave" && method === "POST") {
    await accounts.unbind(db, seat);
    const out = await better.api.signOut({
      headers: request.headers,
      asResponse: true,
    });
    const headers = new Headers({ "cache-control": "no-store" });
    for (const cookie of out.headers.getSetCookie())
      headers.append("set-cookie", cookie);
    return Response.json({ ok: true }, { headers });
  }

  // Personal API keys. The key itself is returned once, when it is made.
  const shown = (k: {
    id: string;
    name: string | null;
    start: string | null;
    createdAt: Date;
    lastRequest: Date | null;
    permissions?: unknown;
  }) => ({
    id: k.id,
    name: k.name,
    start: k.start,
    created: new Date(k.createdAt).getTime(),
    used: k.lastRequest ? new Date(k.lastRequest).getTime() : null,
    scopes: Object.keys(scopes).filter((s) =>
      (k.permissions as Record<string, string[]> | null)?.[s]?.includes("read"),
    ),
  });
  if (action === "/keys" && method === "GET") {
    const list = await better.api.listApiKeys({ headers: request.headers });
    return json({ keys: list.apiKeys.map(shown) });
  }
  if (action === "/keys" && method === "POST") {
    const data = await record(request, 1024);
    const name = String(data?.name ?? "").trim();
    const chosen = Object.keys(scopes).filter(
      (s) => Array.isArray(data?.scopes) && data.scopes.includes(s),
    );
    if (name.length < 1 || name.length > 32)
      return error("Give the key a name of up to 32 characters.");
    if (!chosen.length) return error("Choose at least one thing it may read.");
    if (chosen.includes("analysis") && !chosen.includes("games"))
      return error("KataGo analysis requires game history access.");
    const list = await better.api.listApiKeys({ headers: request.headers });
    if (list.apiKeys.length >= 10)
      return error("You have ten keys. Revoke one to make another.", 409);
    const made = await better.api.createApiKey({
      body: {
        name,
        userId: user.id,
        permissions: Object.fromEntries(chosen.map((s) => [s, ["read"]])),
      },
    });
    return json({ ...shown(made), key: made.key });
  }
  const one = action.match(/^\/keys\/([\w-]{1,64})$/);
  if (one && method === "DELETE") {
    await better.api.deleteApiKey({
      body: { keyId: one[1] },
      headers: request.headers,
    });
    return json({ ok: true });
  }
  return error("Not found.", 404);
}

/** Stripe billing endpoints (signed-in Better Auth sessions only). */
async function billing(
  action: string,
  request: Request,
  env: Env,
  seat: string,
) {
  if (request.method !== "POST") return error("Method not allowed.", 405);
  const on = signIn(env);
  if (!on.on) return error("Sign-in isn't set up here.", 503);
  const better = authFor(request, env);
  const session = await better.api.getSession({ headers: request.headers });
  const user = session?.user ?? null;
  if (!user) return error("Sign in first to manage your plan.", 401);

  const origin = env.ORIGIN || new URL(request.url).origin;
  const ipHash = await hashIp(request.headers.get("cf-connecting-ip"));
  const sub = await getSubscription(env.DB, user.id);

  try {
    if (
      action === "/portal" ||
      action === "/cancel" ||
      action === "/resume" ||
      (action === "/checkout" && needsPortal(sub))
    ) {
      if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PORTAL_CONFIG_ID)
        return error("Billing management isn’t available here.", 503);
      if (!sub?.stripe_customer_id)
        return error("No billing profile found for this account.", 404);
      const portal = await createPortalSession(env, {
        customerId: sub.stripe_customer_id,
        origin,
      });
      return json({ url: portal.url, portal: true });
    }
    if (action === "/checkout") {
      if (!billingOn(env))
        return json(
          {
            error: "Billing isn’t available here.",
            code: "billing_unconfigured",
          },
          503,
        );
      const data = await record(request, 1024);
      const plan = data?.plan;
      if (plan !== "pro" && plan !== "master")
        return error("Choose Moku Pro or Moku Master.");
      const checkout = await openCheckout(env, env.DB, {
        plan,
        account: user.id,
        email: address(user.email),
        origin,
      });
      return checkout
        ? json(checkout)
        : error("Checkout is already in progress. Try again shortly.", 409);
    }
    if (action === "/refresh" || action === "/confirm") {
      let confirmed = true;
      if (action === "/refresh") {
        if (!sub?.stripe_subscription_id)
          return error("No linked subscription.", 404);
        await reconcileSubscription(
          env,
          env.DB,
          user.id,
          sub.stripe_subscription_id,
        );
      } else {
        const data = await record(request, 1024);
        const sessionId = String(data?.sessionId ?? "");
        if (!sessionId) return error("Missing checkout session.");
        confirmed = await confirmCheckoutSession(
          env,
          env.DB,
          user.id,
          sessionId,
        );
      }
      const updated = (
        await coachingStatus(env, env.DB, {
          account: user.id,
          seat: quotaSeat(request, seat),
          ipHash,
        })
      ).status;
      return json({ ok: confirmed, coaching: updated });
    }
  } catch {
    return error("Could not reach Stripe. Try again.", 502);
  }
  return error("Not found.", 404);
}

function publicOrigin(request: Request, env: Env) {
  if (env.ORIGIN) return env.ORIGIN;
  const u = new URL(request.url);
  return u.hostname === "moku.mistystep.io"
    ? "https://moku.mistystep.io"
    : u.origin;
}

async function route(request: Request, env: Env, ctx: ExecutionContext) {
  const path = new URL(request.url).pathname;
  if (path === "/api/health") {
    if (request.method !== "GET" && request.method !== "HEAD")
      return error("Method not allowed.", 405);
    const res = json({
      ok: true,
      service: "moku",
      version: pkg.version,
      release: env.REVISION,
      sha: env.REVISION,
      openapi: "/openapi.json",
      llms: "/llms.txt",
      // Which optional services this deployment has been given.
      posthog: !!env.POSTHOG_KEY,
      sentry: !!env.SENTRY_DSN,
      coach: !!env.OPENROUTER_API_KEY,
      guardrail: !!(env.OPENROUTER_DECISIONS_API_KEY || env.OPENROUTER_API_KEY),
      billing: { on: billingOn(env) },
      signIn: signIn(env),
    });
    return request.method === "HEAD"
      ? new Response(null, { status: res.status, headers: res.headers })
      : res;
  }
  if (path === "/openapi.json") {
    if (request.method !== "GET" && request.method !== "HEAD")
      return error("Method not allowed.", 405);
    const origin = publicOrigin(request, env);
    const bodyText =
      JSON.stringify(openApiDocument(origin, env.REVISION), null, 2) + "\n";
    return new Response(request.method === "HEAD" ? null : bodyText, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=60",
      },
    });
  }
  if (path === "/llms.txt") {
    if (request.method !== "GET" && request.method !== "HEAD")
      return error("Method not allowed.", 405);
    const origin = publicOrigin(request, env);
    const bodyText = llmsText(origin, env.REVISION);
    return new Response(request.method === "HEAD" ? null : bodyText, {
      status: 200,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "public, max-age=60",
      },
    });
  }
  if (path === "/api/puzzles" || path.startsWith("/api/puzzles/")) {
    return handlePuzzles(request, (req, cap) => record(req, cap));
  }
  // Translator use by day, for whoever watches the spend. Counts only.
  if (path === "/api/coach/usage") {
    if (request.method !== "GET" && request.method !== "HEAD")
      return error("Method not allowed.", 405);
    const res = json(await usage(env, env.DB));
    return request.method === "HEAD"
      ? new Response(null, { status: res.status, headers: res.headers })
      : res;
  }
  if (path === "/api/billing/webhook" && request.method === "POST") {
    const raw = await rawText(request, 262_144);
    if (raw === null) return error("Payload too large.", 413);
    const result = await handleStripeWebhook(
      env,
      env.DB,
      raw,
      request.headers.get("stripe-signature"),
    );
    if (!result.ok)
      return error(
        result.status === 503
          ? "Billing webhook isn’t configured."
          : "Invalid Stripe signature.",
        result.status,
      );
    return json({ received: true, event: result.event });
  }
  if (
    (path === "/docs/coach-eval-report.md" ||
      path === "/docs/coach-eval-report") &&
    (request.method === "GET" || request.method === "HEAD")
  ) {
    const reqUrl = new URL(request.url);
    const rawRequested = reqUrl.searchParams.get("raw") === "1";
    const wantsHtml =
      !rawRequested &&
      (request.headers.get("accept") ?? "").includes("text/html");
    const file = wantsHtml
      ? "/docs/coach-eval-view"
      : "/docs/coach-eval-report.md";
    const asset = await env.ASSETS.fetch(new URL(file, request.url));
    if (!asset.ok) return asset;
    const headers = new Headers(asset.headers);
    if (!wantsHtml) headers.set("content-type", "text/markdown; charset=utf-8");
    headers.set("cache-control", "no-cache");
    headers.set("vary", "Accept");
    return new Response(request.method === "HEAD" ? null : asset.body, {
      headers,
    });
  }
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);

  // Sign-in itself, and the personal API a player's agent reads with a key.
  if (path.startsWith("/api/auth/") || path.startsWith("/api/v1")) {
    if (!signIn(env).on) return error("Sign-in isn't set up here.", 503);
    const better = authFor(request, env);
    return path.startsWith("/api/auth/")
      ? better.handler(request)
      : v1(request, env.DB, better, publicOrigin(request, env));
  }

  // The browser's own signals: product events and uncaught errors.
  if (path === "/api/events" && request.method === "POST") {
    const data = await record(request, 1024);
    // The answer says where the signal went and how it was received, so
    // delivery can be checked from the page's own network log.
    const delivered = !(await allowed(request, env, "events"))
      ? {}
      : data?.event === "error"
        ? await failure(env, ctx, "uncaught", { name: data.type }, data)
        : await browserEvent(env, ctx, data);
    return json({ delivered });
  }

  const token = request.headers.get("authorization");
  if (!token || !/^Bearer [a-f0-9]{64}$/.test(token)) {
    return error("Open this game in the browser you used to join.", 401);
  }
  // Only the seat fingerprint travels to storage, never the browser secret.
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token),
  );
  const seat = btoa(String.fromCharCode(...new Uint8Array(digest)));
  if (path.startsWith("/api/moku/"))
    return moku(path.slice(10), request, env, ctx, seat);

  const { account, seats } = await accounts.seatsOf(env.DB, seat);
  if (path === "/api/me" || path.startsWith("/api/me/"))
    return me(path.slice(7), request, env, seat, account);
  if (path.startsWith("/api/billing/"))
    return billing(path.slice(12), request, env, seat);

  const create = path === "/api/games" && request.method === "POST";
  const match = path.match(
    /^\/api\/games\/([A-HJ-NP-Z2-9]{8})(?:\/(join|move|legal|score))?$/,
  );
  const sub = match?.[2];
  const methodOk = !match
    ? false
    : sub === "join" || sub === "move"
      ? request.method === "POST"
      : sub === "score"
        ? request.method === "GET" || request.method === "POST"
        : request.method === "GET";
  if (!create && (!match || !methodOk)) {
    return error("No game found. Check the code.", 404);
  }
  const id = create ? accounts.code() : match![1];
  const action = create ? "create" : (sub ?? "read");
  let data: unknown;
  if (action === "create" || action === "move") {
    data = await record(request, 256);
    if (!data) return error("Invalid game request.");
  } else if (action === "score" && request.method === "POST") {
    data = await record(request, 4096, true);
    if (!data) return error("Invalid score request.");
  }
  return env.MATCHES.getByName(id).fetch("https://match/", {
    method: "POST",
    body: JSON.stringify({ action, id, seats, data }),
  });
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    try {
      return await route(request, env, ctx);
    } catch (e) {
      failure(env, ctx, "request", e);
      return error("Something went wrong. Try again in a moment.", 500);
    }
  },
};

interface SavedMatch {
  game: Omit<Game, "online">;
  black?: string;
  white?: string;
  deadline: number | null;
  timeout?: Color;
}

interface Command {
  id: string;
  action: "create" | "join" | "move" | "read" | "legal" | "score";
  seats: string[]; // the caller's account, device and linked devices
  data?: {
    mode: Game["mode"];
    size: Size;
    handicap?: number;
    komi?: number;
    color?: Color; // the host's choice
    move: number | string;
    ply: number;
    dead?: (number | string)[];
  };
}

function deadline(game: SavedMatch["game"]) {
  return game.updated + (game.mode === "live" ? 120_000 : 3 * 86_400_000);
}

// One object per invite. All reads and writes after request parsing are synchronous,
// so overlapping joins and moves see one committed order, even after eviction.
export class Match {
  private sql: SqlStorage;
  constructor(state: DurableObjectState) {
    this.sql = state.storage.sql;
    this.sql.exec(
      "CREATE TABLE IF NOT EXISTS match_state (id INTEGER PRIMARY KEY, value TEXT NOT NULL)",
    );
  }

  async fetch(request: Request) {
    const { action, seats, id, data } = (await request.json()) as Command;
    const now = Date.now();
    const row = this.sql
      .exec<{ value: string }>("SELECT value FROM match_state WHERE id = 1")
      .toArray()[0];
    let saved: SavedMatch;

    if (action === "create") {
      if (row) return error("That code is in use. Create a new invite.", 409);
      if (
        !data ||
        !["live", "correspondence"].includes(data.mode) ||
        ![9, 13, 19].includes(data.size) ||
        !validRules(data.handicap, data.komi) ||
        ![undefined, 1, 2].includes(data.color)
      ) {
        return error("Choose a board size and a time limit.");
      }
      saved = {
        ...(data.color === 2 ? { white: seats[0] } : { black: seats[0] }),
        deadline: null,
        game: {
          id,
          mode: data.mode,
          pos: initial(data.size, data),
          started: now,
          updated: now,
        },
      };
    } else {
      if (!row) return error("No game found. Check the code.", 404);
      saved = JSON.parse(row.value);
    }

    const game = saved.game;
    const holds = (seat?: string) => !!seat && seats.includes(seat);
    if (
      action === "join" &&
      !holds(saved.black) &&
      !holds(saved.white) &&
      !(saved.black && saved.white) &&
      !game.resigned
    ) {
      saved[saved.black ? "white" : "black"] = seats[0];
      game.updated = now;
      saved.deadline = deadline(game);
    }

    const me = holds(saved.black) ? 1 : holds(saved.white) ? 2 : null;
    if (!me) return error("This game is private or the seat is taken.", 403);

    // Expiration is determined by the server clock even when neither player is online.
    if (saved.deadline !== null && now >= saved.deadline) {
      game.updated = saved.deadline;
      saved.timeout = game.pos.turn;
      saved.deadline = null;
    }
    if (action === "move") {
      if (!data) return error("Invalid game request.");
      if (game.resigned || saved.timeout || game.pos.passes >= 2)
        return error("This game is over.", 409);
      if (data.ply !== game.pos.moves.length)
        return error("The board changed. Check the last move.", 409);
      if (
        typeof data.move === "string" &&
        data.move.trim().toLowerCase() === "resign"
      ) {
        game.resigned = me;
      } else {
        if (!saved.black || !saved.white)
          return error("Wait for your friend to join.", 409);
        if (game.pos.turn !== me) return error("It’s your friend’s turn.", 409);
        const parsedMove = parseMove(data.move, game.pos.size);
        if (parsedMove === null) {
          return error("Choose an intersection on the board.");
        }
        const next = play(game.pos, parsedMove);
        if (!next) return error("That move isn’t legal. Try another point.");
        game.pos = next;
      }
      game.updated = now;
      saved.deadline =
        game.resigned || game.pos.passes >= 2 ? null : deadline(game);
    }

    const value = JSON.stringify(saved);
    if (value !== row?.value)
      this.sql.exec("INSERT OR REPLACE INTO match_state VALUES (1, ?)", value);
    const joined = Boolean(saved.black && saved.white);
    const isFinished = Boolean(
      game.resigned || saved.timeout || game.pos.passes >= 2,
    );
    if (action === "legal") {
      const legal =
        joined && !isFinished
          ? legalState(game.pos)
          : {
              legalMoves: [],
              legalVertices: [],
              koPoint: null,
              koVertex: null,
            };
      return json({
        id: game.id,
        mode: game.mode,
        size: game.pos.size,
        ply: game.pos.moves.length,
        turn: game.pos.turn,
        turnColor: color(game.pos.turn),
        me,
        yourTurn: joined && !isFinished && game.pos.turn === me,
        joined,
        finished: isFinished,
        passes: game.pos.passes,
        resigned: game.resigned ?? null,
        timeout: saved.timeout ?? null,
        komi: game.pos.komi ?? defaultKomi,
        handicap: game.pos.handicap ?? 0,
        captures: game.pos.captures,
        koPoint: legal.koPoint,
        koVertex: legal.koVertex,
        legalMoves: legal.legalMoves,
        legalVertices: legal.legalVertices,
        board: game.pos.board,
      });
    }
    if (action === "score") {
      const deadSet = new Set<number>();
      if (data?.dead !== undefined) {
        if (
          !Array.isArray(data.dead) ||
          data.dead.length > game.pos.board.length
        )
          return error("Dead stones must be a list of occupied intersections.");
        for (const entry of data.dead) {
          const idx = parseMove(entry, game.pos.size);
          if (idx === null || idx < 0 || game.pos.board[idx] === 0)
            return error("Dead stones must refer to occupied intersections.");
          deadSet.add(idx);
        }
      }
      const dead = [...deadSet].sort((a, b) => a - b);
      const area = score(game.pos, dead);
      let winner: "Black" | "White" | null = null;
      let by: "points" | "resignation" | "time" | null = null;
      let margin: number | null = null;
      let resultText: string | null = null;
      if (isFinished) {
        const loss = game.resigned || saved.timeout;
        if (loss) {
          winner = color(3 - loss) as "Black" | "White";
          by = game.resigned ? "resignation" : "time";
          resultText = winner + " wins · " + by;
        } else {
          winner = area.black > area.white ? "Black" : "White";
          by = "points";
          margin = Math.abs(area.black - area.white);
          resultText = winner + " wins by " + points(margin);
        }
      }
      return json({
        id: game.id,
        size: game.pos.size,
        ply: game.pos.moves.length,
        komi: game.pos.komi ?? defaultKomi,
        finished: isFinished,
        status: isFinished ? "finished" : "in_progress",
        winner,
        by,
        margin,
        result: resultText,
        black: area.black,
        white: area.white,
        dead,
        deadVertices: dead.map((i) => vertexName(i, game.pos.size)),
        territory: area.territory,
      });
    }
    const online: Game["online"] = {
      me,
      joined,
      deadline: saved.deadline,
      timeout: saved.timeout,
    };
    return json({ ...game, online } satisfies Game);
  }
}

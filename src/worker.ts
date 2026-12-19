import { initial, play, replay, score } from "./go";
import * as accounts from "./accounts";
import { choose, point, query, reading, verdict, type KataTurn } from "./kata";
import { opponent } from "./rank";
import { teach, usage, type Coach } from "./coach";
import { browserEvent, capture, failure, type Signals } from "./telemetry";
import type { Color, Game, Position, Size } from "./types";
export { Engine } from "./engine";

interface Env extends Signals, Coach {
  ASSETS: Fetcher;
  MATCHES: DurableObjectNamespace;
  ENGINE: DurableObjectNamespace;
  DB: D1Database;
  LIMIT: RateLimit;
  COACH_LIMIT: RateLimit;
  CLERK_PUBLISHABLE_KEY?: string;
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

// A proxy may stream a small POST without a Content-Length header. Cap the
// bytes we actually read rather than trusting (or requiring) that header.
async function body(request: Request, cap: number) {
  const reader = request.body?.getReader();
  if (!reader) return;
  const buffer = new Uint8Array(cap);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done)
      return length
        ? (JSON.parse(
            new TextDecoder().decode(buffer.subarray(0, length)),
          ) as unknown)
        : undefined;
    if (length + value.length > buffer.length) {
      await reader.cancel();
      return null;
    }
    buffer.set(value, length);
    length += value.length;
  }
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
  const { size, moves } = data as { size: Size; moves: number[] };
  if (
    ![9, 13, 19].includes(size) ||
    !Array.isArray(moves) ||
    moves.length > 800
  )
    return null;
  try {
    return replay(size, moves);
  } catch {
    return null;
  }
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
  if (!["move", "ask", "explain"].includes(action))
    return error("Not found.", 404);
  if (!(await allowed(request, env, "moku", seat)))
    return error("Moku needs a moment to catch up. Try again shortly.", 429);
  const data = await record(request, 8192);
  const pos = data && position(data);
  if (!pos) return error("That position can’t be read.");
  if (action === "explain") {
    const lesson = await teach(
      env,
      env.DB,
      pos,
      data,
      () => allowed(request, env, "coach", seat, env.COACH_LIMIT),
      fetch,
      (why) => void failure(env, ctx, "coach " + why, new Error(why)),
    );
    // Every answer, paid or not, is visible in PostHog with what it cost.
    if (lesson.source !== "off")
      void capture(env, ctx, "coach_explained", {
        runtime: "worker",
        source: lesson.source,
        prompt_tokens: lesson.spent?.prompt_tokens,
        completion_tokens: lesson.spent?.completion_tokens,
        cost_usd: lesson.spent?.cost,
      });
    return json({ text: lesson.text });
  }
  if (pos.passes >= 2) return error("This game is over.", 409);
  const { size, moves } = pos;
  const n = moves.length;
  const started = Date.now();
  try {
    if (action === "move") {
      const grade = opponent(Number.isFinite(data.grade) ? +data.grade! : 25);
      const turns = await analyze(
        query(size, moves, { turns: n ? [n - 1, n] : [0], visits: 32, grade }),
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
    const turns = await analyze(
      query(size, next === undefined ? moves : [...moves, next], {
        turns: next === undefined ? [n] : [n, n + 1],
        visits: 80,
        ownership: true,
      }),
    );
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
    failure(env, ctx, "engine " + action, e);
    return error("Moku can’t reach the engine right now. Try again.", 503);
  }
}

/** Account state and cross-device sync. */
async function me(
  action: string,
  request: Request,
  env: Env,
  seat: string,
  account: string | null,
) {
  const db = env.DB;
  const post = request.method === "POST";
  const data = await record(request, 600_000, true);
  if (!data) return error("Invalid request.");
  const games = Array.isArray(data.games) ? data.games.slice(0, 400) : [];
  const state = async (id: string | null, since = 0) =>
    json({
      ...(id ? await accounts.summary(db, id, since) : { account: null }),
      coach: !!env.OPENROUTER_API_KEY,
      clerk: env.CLERK_PUBLISHABLE_KEY ?? null,
    });
  if (action === "" && request.method === "GET")
    return state(
      account,
      Number(new URL(request.url).searchParams.get("since")) || 0,
    );
  if (action === "" && post) {
    const id = account ?? (await accounts.open(db, seat));
    await accounts.store(db, id, games);
    return state(id);
  }
  if (action === "/join" && post) {
    if (!(await allowed(request, env, "join", seat)))
      return error("Too many tries. Wait a minute, then try again.", 429);
    const link = String(data.code ?? "")
      .replace(/[\s-]/g, "")
      .toUpperCase();
    const id = /^[A-HJ-NP-Z2-9]{8}$/.test(link)
      ? await accounts.join(db, seat, link)
      : null;
    if (!id)
      return error("That code isn’t valid any more. Ask for a new one.", 404);
    await accounts.store(db, id, games);
    return state(id);
  }
  if (action === "/clerk" && post) {
    const user = await accounts.clerkUser(
      env.CLERK_PUBLISHABLE_KEY,
      request.headers.get("x-clerk-token"),
    );
    if (!user) return error("Sign-in couldn’t be confirmed. Try again.", 401);
    const id = await accounts.signIn(db, seat, user);
    await accounts.store(db, id, games);
    return state(id);
  }
  if (action === "/leave" && post) {
    await accounts.leave(db, seat);
    return state(null);
  }
  if (!account) return error("Turn on sync for this device first.", 409);
  if (action === "/games" && request.method === "PUT") {
    await accounts.store(db, account, games);
    return json({ ok: true });
  }
  if (action === "/code" && post)
    return json(await accounts.invite(db, account));
  return error("Not found.", 404);
}

async function route(request: Request, env: Env, ctx: ExecutionContext) {
  const path = new URL(request.url).pathname;
  if (path === "/api/health")
    return json({
      sha: env.REVISION,
      // Which optional services this deployment has been given.
      posthog: !!env.POSTHOG_KEY,
      sentry: !!env.SENTRY_DSN,
      coach: !!env.OPENROUTER_API_KEY,
      clerk: !!env.CLERK_PUBLISHABLE_KEY,
    });
  // Translator use by day, for whoever watches the spend. Counts only.
  if (path === "/api/coach/usage" && request.method === "GET")
    return json(await usage(env, env.DB));
  if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);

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

  const create = path === "/api/games" && request.method === "POST";
  const match = path.match(
    /^\/api\/games\/([A-HJ-NP-Z2-9]{8})(?:\/(join|move))?$/,
  );
  if (!create && (!match || request.method !== (match[2] ? "POST" : "GET"))) {
    return error("No game found. Check the code.", 404);
  }
  const id = create ? accounts.code() : match![1];
  const action = create ? "create" : (match![2] ?? "read");
  let data: unknown;
  if (action === "create" || action === "move") {
    data = await record(request, 256);
    if (!data) return error("Invalid game request.");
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
  black: string;
  white?: string;
  deadline: number | null;
  timeout?: Color;
}

interface Command {
  id: string;
  action: "create" | "join" | "move" | "read";
  seats: string[]; // the caller's account, device and linked devices
  data: {
    mode: Game["mode"];
    size: Size;
    move: number | "resign";
    ply: number;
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
        !["live", "correspondence"].includes(data.mode) ||
        ![9, 13, 19].includes(data.size)
      ) {
        return error("Choose a board size and a time limit.");
      }
      saved = {
        black: seats[0],
        deadline: null,
        game: { id, mode: data.mode, pos: initial(data.size), updated: now },
      };
    } else {
      if (!row) return error("No game found. Check the code.", 404);
      saved = JSON.parse(row.value);
    }

    const game = saved.game;
    if (
      action === "join" &&
      !seats.includes(saved.black) &&
      !saved.white &&
      !game.resigned
    ) {
      saved.white = seats[0];
      game.updated = now;
      saved.deadline = deadline(game);
    }

    const me = seats.includes(saved.black)
      ? 1
      : saved.white && seats.includes(saved.white)
        ? 2
        : null;
    if (!me) return error("This game is private or the seat is taken.", 403);

    // Expiration is determined by the server clock even when neither player is online.
    if (saved.deadline !== null && now >= saved.deadline) {
      game.updated = saved.deadline;
      saved.timeout = game.pos.turn;
      saved.deadline = null;
    }
    if (action === "move") {
      if (game.resigned || saved.timeout || game.pos.passes >= 2)
        return error("This game is over.", 409);
      if (data.ply !== game.pos.moves.length)
        return error("The board changed. Check the last move.", 409);
      if (data.move === "resign") {
        game.resigned = me;
      } else {
        if (!saved.white) return error("Wait for your friend to join.", 409);
        if (game.pos.turn !== me) return error("It’s your friend’s turn.", 409);
        if (
          !Number.isInteger(data.move) ||
          data.move < -1 ||
          data.move >= game.pos.board.length
        ) {
          return error("Choose an intersection on the board.");
        }
        const next = play(game.pos, data.move);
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
    const online: Game["online"] = {
      me,
      joined: Boolean(saved.white),
      deadline: saved.deadline,
      timeout: saved.timeout,
    };
    return json({ ...game, online } satisfies Game);
  }
}

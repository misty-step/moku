import { mover } from "./go";
// The personal API: a player's own rank, games and KataGo analysis, read-only,
// for whatever agent they hand a key to. Documented in public/agents.md.
import { checkpoint } from "./checkpoint";
import * as accounts from "./accounts";
import { address, type Auth, type Scope } from "./auth";
import { vertex } from "./kata";
import { rankName } from "./rank";
import { ledger, sgf, summary, unpack } from "./record";
import { finished } from "./study";
import type { Game } from "./types";

// Indented, so a person opening an endpoint in a browser can read it too.
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, null, 2) + "\n", {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
const docs = "/agents.md";
const problem = (status: number, error: string) =>
  json({ error, docs }, status);

/** What the API offers, for an agent that arrives with nothing but the URL. */
const index = (origin: string) => ({
  name: "Moku personal API",
  about:
    "Read-only access to one player's Go rank, game history and KataGo analysis.",
  docs: origin + docs,
  authentication:
    "Authorization: Bearer <api_key>. Keys are made in Moku under Account, Personal API keys.",
  endpoints: {
    "GET /api/v1/me": "Requires profile. Current rank, profile and game counts.",
    "GET /api/v1/games":
      "Requires games. Game history, newest first. Query: limit (1-100, default 20), cursor.",
    "GET /api/v1/games/{id}":
      "Requires games. Every move and SGF. Add analysis for KataGo mistakes.",
  },
});

async function all(db: D1Database, user: string) {
  return (await accounts.games(db, user))
    .map(unpack)
    .filter((g): g is Game => !!g);
}

/** `origin` is the public address, which links in the answers point back to. */
export async function v1(
  request: Request,
  db: D1Database,
  auth: Auth,
  origin: string,
) {
  const url = new URL(request.url);
  const path = url.pathname.slice("/api/v1".length).replace(/\/$/, "");
  if (request.method !== "GET")
    return problem(405, "This API is read-only. Use GET.");
  if (!path) return json(index(origin));
  const route = path.match(/^\/(me|games)(?:\/([\w-]{1,64}))?$/);
  if (!route || (route[1] === "me" && route[2]))
    return problem(404, "No such endpoint.");
  const scope: Scope = route[1] === "me" ? "profile" : "games";
  const key = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(\S+)$/)?.[1];
  if (!key)
    return problem(401, "Send your key as Authorization: Bearer <api_key>.");
  const checked = await auth.api.verifyApiKey({
    body: { key, permissions: { [scope]: ["read"] } },
  });
  if (!checked.valid || !checked.key) {
    const code = String(checked.error?.code ?? "");
    if (code === "RATE_LIMITED" || code === "USAGE_EXCEEDED")
      return problem(429, "Too many requests for this key. Wait a minute.");
    // The key itself may be good and simply lack this scope.
    const plain = await auth.api.verifyApiKey({ body: { key } });
    return plain.valid
      ? problem(403, `This key doesn't include the "${scope}" scope.`)
      : problem(401, "That API key isn't valid. It may have been revoked.");
  }
  const user = checked.key.referenceId;
  const may = (s: Scope) =>
    !!(checked.key!.permissions as Record<string, string[]> | null)?.[
      s
    ]?.includes("read");
  const games = await all(db, user);
  const seed = await checkpoint(db, user);
  const book = ledger(games, seed);

  if (route[1] === "me") {
    const person = await db
      .prepare(
        'SELECT name, email, "createdAt" AS since FROM "user" WHERE id = ?',
      )
      .bind(user)
      .first<{ name: string; email: string; since: string }>();
    const ranked = book.standing.games;
    const count = (test: (g: Game) => boolean) => games.filter(test).length;
    return json({
      id: user,
      name: person?.name || null,
      email: person ? address(person.email) : null,
      member_since: person ? new Date(person.since).toISOString() : null,
      rank:
        ranked || seed
          ? {
              label: rankName(book.standing.grade),
              // Still moving in large steps until enough games are in.
              settled: book.standing.settled,
              ranked_games: ranked,
              wins: book.wins,
              losses: ranked - book.wins,
            }
          : null,
      games: {
        total: games.length,
        finished: count(finished),
        in_progress: count((g) => !finished(g)),
        against_moku: count((g) => g.mode === "solo"),
        with_friends: count((g) => !!g.online),
        by_board_size: Object.fromEntries(
          [9, 13, 19].map((n) => [n, count((g) => g.pos.size === n)]),
        ),
      },
    });
  }

  if (!route[2]) {
    const limit = Math.min(
      100,
      Math.max(1, Math.floor(Number(url.searchParams.get("limit")) || 20)),
    );
    // The cursor is the position reached so far in the newest-first list.
    const from = Math.max(
      0,
      Math.floor(Number(url.searchParams.get("cursor")) || 0),
    );
    const page = games.slice(from, from + limit);
    const next = from + limit < games.length ? String(from + limit) : null;
    return json({
      games: page.map((g) => ({
        ...summary(g, book.steps),
        url: `${origin}/api/v1/games/${g.id}`,
      })),
      total: games.length,
      next_cursor: next,
    });
  }

  const g = games.find((x) => x.id === route[2]);
  if (!g) return problem(404, "No game with that id in this account.");
  const { size, moves } = g.pos;
  return json({
    ...summary(g, book.steps),
    url: `${origin}/api/v1/games/${g.id}`,
    rules: `Area scoring, positional superko, no suicide, komi ${g.pos.komi ?? 6.5}${g.pos.handicap ? `, handicap ${g.pos.handicap}` : ""}`,
    moves: moves.map((m, i) => ({
      number: i + 1,
      colour: mover(i, g.pos.handicap) === 2 ? "White" : "Black",
      point: vertex(m, size),
    })),
    sgf: sgf(g),
    analysis: may("analysis")
      ? {
          engine: "KataGo",
          about:
            "Moves KataGo marked as costing at least 2 points or 6% of win chance when they were played against Moku.",
          key_moments: (g.moments ?? [])
            .filter((m) => m.ply < moves.length)
            .map((m) => ({
              move_number: m.ply + 1,
              colour: mover(m.ply, g.pos.handicap) === 2 ? "White" : "Black",
              played: vertex(moves[m.ply], size),
              engine_choice: vertex(m.best, size),
              points_lost: Number(m.loss.toFixed(1)),
              winrate_lost_percent: Math.round(m.drop * 100),
            })),
        }
      : `Not included: this key lacks the "analysis" scope.`,
  });
}

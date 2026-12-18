import { initial, play } from "./go";
import type { Color, Game, Size } from "./types";

interface Env {
  ASSETS: Fetcher;
  MATCHES: DurableObjectNamespace;
  REVISION: string;
}

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function invite() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(8)),
    (n) => alphabet[n % 32],
  ).join("");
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
async function commandBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return;
  const buffer = new Uint8Array(256);
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done)
      return JSON.parse(
        new TextDecoder().decode(buffer.subarray(0, length)),
      ) as unknown;
    if (length + value.length > buffer.length) {
      await reader.cancel();
      return;
    }
    buffer.set(value, length);
    length += value.length;
  }
}

export default {
  async fetch(request: Request, env: Env) {
    const path = new URL(request.url).pathname;
    if (path === "/api/health") return json({ sha: env.REVISION });
    if (!path.startsWith("/api/")) return env.ASSETS.fetch(request);

    const create = path === "/api/games" && request.method === "POST";
    const route = path.match(
      /^\/api\/games\/([A-HJ-NP-Z2-9]{8})(?:\/(join|move))?$/,
    );
    if (!create && (!route || request.method !== (route[2] ? "POST" : "GET"))) {
      return error("No game found. Check the code.", 404);
    }
    const token = request.headers.get("authorization");
    if (!token || !/^Bearer [a-f0-9]{64}$/.test(token)) {
      return error("Open this game in the browser you used to join.", 401);
    }

    const id = create ? invite() : route![1];
    const action = create ? "create" : (route![2] ?? "read");
    let data: unknown;
    if (action === "create" || action === "move") {
      data = await commandBody(request).catch(() => null);
      if (!data || typeof data !== "object" || Array.isArray(data))
        return error("Invalid game request.");
    }

    // Only the seat fingerprint travels to storage, never the browser secret.
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(token),
    );
    const seat = btoa(String.fromCharCode(...new Uint8Array(digest)));
    return env.MATCHES.getByName(id).fetch("https://match/", {
      method: "POST",
      body: JSON.stringify({ action, id, seat, data }),
    });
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
  seat: string;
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
    const { action, seat, id, data } = (await request.json()) as Command;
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
        black: seat,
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
      seat !== saved.black &&
      !saved.white &&
      !game.resigned
    ) {
      saved.white = seat;
      game.updated = now;
      saved.deadline = deadline(game);
    }

    const me = seat === saved.black ? 1 : seat === saved.white ? 2 : null;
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

import type { CoachingStatus } from "./billing";
import type { Game, Size } from "./types";

export class ApiError extends Error {
  status: number;
  code?: string;
  resetAt?: string;
  coaching?: CoachingStatus;
  constructor(
    message: string,
    status: number,
    meta?: { code?: string; resetAt?: string; coaching?: CoachingStatus },
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = meta?.code;
    this.resetAt = meta?.resetAt;
    this.coaching = meta?.coaching;
  }
}

export function browserKey() {
  const name = "moku-seat";
  let token = localStorage.getItem(name);
  if (!token) {
    token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
    localStorage.setItem(name, token);
  }
  return token;
}

/** One authorized call to this site's API. Errors carry a sentence fit to show. */
export async function api<T>(
  path: string,
  options: {
    method?: string;
    data?: object;
    headers?: Record<string, string>;
    timeout?: number;
    signal?: AbortSignal;
    fallback?: string;
  } = {},
): Promise<T> {
  const { data, fallback = "Couldn’t reach Moku. Try again." } = options;
  const response = await fetch("/api" + path, {
    method: options.method ?? (data ? "POST" : "GET"),
    headers: {
      authorization: "Bearer " + browserKey(),
      "content-type": "application/json",
      ...options.headers,
    },
    body: data && JSON.stringify(data),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([
      AbortSignal.timeout(options.timeout ?? 12_000),
      ...(options.signal ? [options.signal] : []),
    ]),
  }).catch(() => {
    throw new Error("Can’t reach Moku. Check your connection.");
  });
  const result = (await response.json().catch(() => null)) as
    | (T & {
        error?: string;
        code?: string;
        resetAt?: string;
        coaching?: CoachingStatus;
      })
    | null;
  if (!response.ok || !result)
    throw new ApiError(result?.error ?? fallback, response.status, {
      code: result?.code,
      resetAt: result?.resetAt,
      coaching: result?.coaching,
    });
  return result;
}

async function gameRequest(path: string, data?: object): Promise<Game> {
  const game = await api<Game>("/games" + path, {
    data,
    fallback: "Couldn’t open the game. Try again.",
  });
  if (!game.online) throw new Error("Couldn’t open the game. Try again.");
  return game;
}

export function createGame(
  mode: "live" | "correspondence",
  size: Size,
  setup: { handicap?: number; komi?: number; color?: 1 | 2 } = {},
) {
  return gameRequest("", { mode, size, ...setup });
}

export async function joinGame(code: string) {
  const id = code.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-HJ-NP-Z2-9]{8}$/.test(id))
    throw new Error("Check the eight-character invite code.");
  return gameRequest("/" + id + "/join", {});
}

export function readGame(id: string) {
  return gameRequest("/" + id);
}

export function sendMove(game: Game, move: number | "resign") {
  return gameRequest("/" + game.id + "/move", {
    move,
    ply: game.pos.moves.length,
  });
}

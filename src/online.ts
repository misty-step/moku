import type { Game, Size } from "./types";

function browserKey() {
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

async function gameRequest(path: string, data?: object): Promise<Game> {
  const token = browserKey();
  const response = await fetch("/api/games" + path, {
    method: data ? "POST" : "GET",
    headers: {
      authorization: "Bearer " + token,
      "content-type": "application/json",
    },
    body: data && JSON.stringify(data),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  }).catch(() => {
    throw new Error("Can’t reach the game. Check your connection.");
  });
  const result = (await response.json().catch(() => null)) as
    (Game & { error?: string }) | null;
  if (!response.ok || !result?.online)
    throw new Error(result?.error ?? "Couldn’t open the game. Try again.");
  return result;
}

export function createGame(mode: "live" | "correspondence", size: Size) {
  return gameRequest("", { mode, size });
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

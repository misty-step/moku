import { useEffect, useRef, useState } from "react";
import { readGame } from "./online";
import { finished, fresh } from "./study";
import { replay } from "./go";
import type { Game } from "./types";

function load(): Game[] {
  try {
    const saved: Game[] = JSON.parse(localStorage.games || "[]");
    if (saved.length)
      return saved.map((g) => ({ ...g, pos: replay(g.pos.size, g.pos.moves) }));
  } catch {
    /* Corrupt or unavailable browser storage: start a board in memory. */
  }
  return [fresh("solo", 9)];
}

export function useLibrary() {
  const [games, setGames] = useState(load);
  const [id, select] = useState(localStorage.current);
  const game = games.find((g) => g.id === id) ?? games[0];
  const [warning, warn] = useState("");
  const latest = useRef(games);
  useEffect(() => {
    latest.current = games;
    try {
      localStorage.current = game.id;
      localStorage.games = JSON.stringify(
        games.map((g) => ({
          ...g,
          pos: { size: g.pos.size, moves: g.pos.moves },
        })),
      );
    } catch {
      warn("Browser storage is full. New moves may not be saved.");
    }
  }, [games, game.id]);
  function save(next: Game) {
    setGames((all) => {
      const old = all.find((g) => g.id === next.id);
      if (
        old?.online &&
        next.updated <= old.updated &&
        next.pos.moves.length <= old.pos.moves.length &&
        (!finished(next) || finished(old)) &&
        old.online.joined === next.online?.joined
      )
        return all;
      return [next, ...all.filter((g) => g.id !== next.id)];
    });
  }
  useEffect(() => {
    let live = true;
    const inFlight = new Set<string>();
    async function sync(g: Game) {
      if (inFlight.has(g.id)) return;
      inFlight.add(g.id);
      try {
        const update = await readGame(g.id);
        if (live) {
          save(update);
          if (g.id === game.id) warn("");
        }
      } catch {
        if (live && g.id === game.id) warn("Reconnecting to your game…");
      } finally {
        inFlight.delete(g.id);
      }
    }
    let tick = 0;
    function poll() {
      if (document.hidden) return;
      for (const g of latest.current) {
        if (!g.online || finished(g)) continue;
        const rate =
          g.mode === "live" || !g.online.joined ? 1 : g.id === game.id ? 3 : 10;
        if (tick % rate === 0) void sync(g);
      }
      tick++;
    }
    warn("");
    poll();
    const timer = setInterval(poll, 1600);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [game.id]);
  return { games, game, warning, save, select };
}

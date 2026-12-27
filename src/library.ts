import { useEffect, useRef, useState } from "react";
import { readGame } from "./online";
import { finished, fresh } from "./study";
import { unpack } from "./record";
import { rulesOf } from "./go";
import { validResult, validStart, type PuzzleResult } from "./puzzleProgress";
import type { PuzzleStart } from "./skills";
import type { Game } from "./types";

/** A game as it is stored and synced: the move record, not the derived board. */
export const pack = (g: Game) => ({
  ...g,
  pos: { size: g.pos.size, moves: g.pos.moves, ...rulesOf(g.pos) },
});
function load(opening?: Game): Game[] {
  try {
    const saved: Game[] = JSON.parse(localStorage.games || "[]");
    // One record that can't be replayed must not cost the player the others.
    const games = saved.map(unpack).filter((g): g is Game => !!g);
    if (games.length) return opening ? [opening, ...games] : games;
  } catch {
    /* Corrupt or unavailable browser storage: start a board in memory. */
  }
  return [opening ?? fresh("solo", 9)];
}

// Keep the signed-out library available offline, but never import it into a
// different account. Restore that player's own cache if they come back.
export function switchLibrary(account: string) {
  const prior = localStorage.libraryOwner;
  if (prior === account) return false;
  if (prior) {
    for (const [kept, shelf] of [
      ["games", "library:"],
      ["solved", "solved:"],
      ["puzzleStarts", "puzzleStarts:"],
    ]) {
      localStorage[shelf + prior] = localStorage[kept] || "[]";
      localStorage[kept] = localStorage[shelf + account] || "[]";
      localStorage.removeItem(shelf + account);
    }
    localStorage.removeItem("current");
  }
  localStorage.libraryOwner = account;
  return !!prior;
}

const solvedHere = () => {
  try {
    return new Set<string>(JSON.parse(localStorage.solved || "[]"));
  } catch {
    return new Set<string>();
  }
};
export function puzzleStarts(): PuzzleStart[] {
  try {
    const starts = JSON.parse(localStorage.puzzleStarts || "[]");
    return Array.isArray(starts) ? starts : [];
  } catch {
    return [];
  }
}

// A storage event only reaches the other tabs. Update the open profile or
// puzzle here too, even if the only new evidence is a first try.
export const puzzleChange = "moku-puzzles";
const notifyPuzzles = () => dispatchEvent(new Event(puzzleChange));

export function pendingPuzzles(known: Map<string, PuzzleResult>) {
  const local = new Map<string, PuzzleResult>();
  for (const id of solvedHere()) local.set(id, { id, solved: true });
  for (const start of puzzleStarts()) {
    if (!validStart(start) || local.get(start.id)?.start) continue;
    const { id, theme, first } = start;
    local.set(id, { id, solved: local.has(id), start: { id, theme, first } });
  }
  return [...local.values()].filter((r) => {
    const saved = known.get(r.id);
    return validResult(r) && (!saved || (r.solved && !saved.solved));
  });
}

export function mergePuzzles(results: PuzzleResult[]) {
  if (!results.length) return;
  const solved = solvedHere();
  const starts = new Map(puzzleStarts().map((s) => [s?.id, s]));
  let changed = false;
  for (const { id, solved: done, start } of results) {
    if (done && !solved.has(id)) {
      solved.add(id);
      changed = true;
    }
    // A legacy badge already on the account predates this device’s attempt.
    if (done && !start && starts.delete(id)) changed = true;
    const here = starts.get(id);
    if (start && (here?.first !== start.first || here?.theme !== start.theme)) {
      starts.set(id, start);
      changed = true;
    }
  }
  if (!changed) return;
  localStorage.puzzleStarts = JSON.stringify([...starts.values()]);
  localStorage.solved = JSON.stringify([...solved]);
  notifyPuzzles();
}

/** Freeze the first legal answer or hint, even across retries and reloads.
 * A start is evidence only once its puzzle is also in the solved set. */
export function startPuzzle(id: string, theme: string, first: boolean) {
  const starts = puzzleStarts();
  if (solvedHere().has(id) || starts.some((s) => s?.id === id)) return;
  try {
    localStorage.puzzleStarts = JSON.stringify([
      ...starts,
      { id, theme, first },
    ]);
    notifyPuzzles();
  } catch {
    // Without the first outcome the completion alone cannot be scored.
  }
}

/** The puzzles this player has solved, by id, kept with their games. */
export function useSolved() {
  const [solved, set] = useState(solvedHere);
  useEffect(() => {
    const update = () => set(solvedHere());
    const heard = (e: StorageEvent) => {
      if (e.key === "solved" || e.key === "puzzleStarts") update();
    };
    addEventListener("storage", heard);
    addEventListener(puzzleChange, update);
    return () => {
      removeEventListener("storage", heard);
      removeEventListener(puzzleChange, update);
    };
  }, []);
  function solve(id: string) {
    // Read again first: another tab may have solved some since.
    const all = solvedHere().add(id);
    try {
      localStorage.solved = JSON.stringify([...all]);
      notifyPuzzles();
    } catch {
      set(all);
      /* Storage is full or off: the badge lasts until the page closes. */
    }
  }
  return { solved, solve };
}

export function useLibrary(opening?: Game) {
  const [games, setGames] = useState(() => load(opening));
  const [id, select] = useState(opening?.id ?? localStorage.current);
  const game = games.find((g) => g.id === id) ?? games[0];
  const [warning, warn] = useState("");
  const latest = useRef(games);
  const owner = useRef(localStorage.libraryOwner);
  useEffect(() => {
    if (owner.current && owner.current !== localStorage.libraryOwner) return;
    owner.current = localStorage.libraryOwner;
    latest.current = games;
    try {
      localStorage.current = game.id;
      localStorage.games = JSON.stringify(games.map(pack));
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
  /** Take in games from another device. The newer copy of each game wins. */
  function merge(remote: Game[]) {
    setGames((all) => {
      let next = all;
      for (const r of remote) {
        const mine = next.find((g) => g.id === r.id);
        if (mine && mine.updated >= r.updated) continue;
        // A record this version can't replay is left where it is.
        const game = unpack(r);
        if (!game) continue;
        next = mine
          ? next.map((g) => (g.id === r.id ? game : g))
          : [...next, game];
      }
      return next;
    });
  }
  // Another tab of this browser saved its games: take in whatever is newer
  // there, so two tabs never disagree about a game or overwrite each other.
  useEffect(() => {
    const heard = (e: StorageEvent) => {
      if (e.key === "libraryOwner" && e.oldValue) return location.reload();
      if (owner.current && owner.current !== localStorage.libraryOwner) return;
      if (e.key !== "games" || !e.newValue) return;
      try {
        merge(JSON.parse(e.newValue));
      } catch {
        /* Not a list of games: nothing to take in. */
      }
    };
    addEventListener("storage", heard);
    return () => removeEventListener("storage", heard);
  }, []);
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
  return { games, game, warning, save, select, merge };
}

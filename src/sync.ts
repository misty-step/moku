// Who this browser belongs to. A guest keeps everything in local storage.
// Signing in lets games, rank and puzzle progress follow the player.
import { useEffect, useRef, useState } from "react";
import { createAuthClient } from "better-auth/client";
import { magicLinkClient } from "better-auth/client/plugins";
import { passkeyClient } from "@better-auth/passkey/client";
import type { CoachingStatus } from "./billing";
import { api } from "./online";
import type { Checkpoint } from "./rank";
import {
  mergePuzzles,
  pack,
  pendingPuzzles,
  puzzleChange,
  switchLibrary,
} from "./library";
import type { PuzzleResult, PuzzleUpdate } from "./puzzleProgress";
import { track } from "./signals";
import type { Game } from "./types";

export interface Me {
  placement?: Checkpoint | null;
  /** `email` is null for an account made with a passkey alone. */
  user: {
    id: string;
    email: string | null;
    since: number;
    passkeys: number;
  } | null;
  games?: Game[];
  puzzles?: PuzzleUpdate;
  coach: boolean;
  coaching?: CoachingStatus;
  /** Whether this copy of Moku can sign people in, and whether by email. */
  signIn: { on: boolean; email: boolean };
}
export interface ApiKey {
  id: string;
  name: string | null;
  start: string | null;
  created: number;
  used: number | null;
  scopes: string[];
  /** Present once, in the answer to creating it. */
  key?: string;
}

const client = createAuthClient({
  plugins: [magicLinkClient(), passkeyClient()],
});
/** Better Auth answers with `{ error }` rather than throwing; say it plainly. */
function settle<T>(
  result: {
    data: T | null;
    error: { message?: string; status?: number } | null;
  },
  fallback: string,
) {
  if (result.error)
    throw new Error(
      result.error.status === 429
        ? "Too many tries. Wait a minute, then try again."
        : fallback,
    );
  return result.data;
}

export function useSync(games: Game[], merge: (games: Game[]) => void) {
  const [me, setMe] = useState<Me | null>(null);
  const [syncedAt, setSyncedAt] = useState(0);
  const sent = useRef(new Map<string, number>());
  const cursor = useRef(0);
  const puzzles = useRef({
    revision: 0,
    known: new Map<string, PuzzleResult>(),
  });
  const account = me?.user?.id;
  const signedIn = !!account;
  const [seed, setSeed] = useState<Checkpoint | null>(() => {
    try {
      return JSON.parse(
        localStorage["rank:" + (localStorage.libraryOwner || "")] || "null",
      );
    } catch {
      return null;
    }
  });
  const rankKey = "rank:" + (account || localStorage.libraryOwner || "");
  function place(grade: number) {
    const next = { grade, updated: Date.now() };
    localStorage[rankKey] = JSON.stringify(next);
    setSeed(next);
  }
  useEffect(() => {
    if (!account) return;
    const remote = me?.placement;
    if (remote && (!seed || remote.updated > seed.updated)) {
      localStorage[rankKey] = JSON.stringify(remote);
      setSeed(remote);
    } else if (seed && (!remote || seed.updated > remote.updated)) {
      localStorage[rankKey] = JSON.stringify(seed);
      localStorage.removeItem("rank:");
      void api("/me/placement", {
        method: "PUT",
        data: seed,
        headers: { "x-moku-account": account },
      }).catch(() => {}); // retry on the next pull
    }
  }, [account, seed, me, rankKey]);

  // Only advance after the browser has kept the new records. A full disk
  // must not prevent the rest of the account from loading.
  function receive(update: PuzzleUpdate) {
    if (update.revision <= puzzles.current.revision) return;
    try {
      mergePuzzles(update.results);
    } catch {
      return;
    }
    for (const r of update.results) puzzles.current.known.set(r.id, r);
    puzzles.current.revision = update.revision;
  }

  function take(state: Me) {
    if (state.user && switchLibrary(state.user.id)) {
      location.replace("/?signed-in");
      return;
    }
    if (!state.user) puzzles.current = { revision: 0, known: new Map() };
    else if (state.puzzles) receive(state.puzzles);
    for (const g of state.games ?? []) {
      sent.current.set(g.id, Math.max(sent.current.get(g.id) ?? 0, g.updated));
      cursor.current = Math.max(cursor.current, g.updated);
    }
    if (state.games?.length) merge(state.games);
    setMe({ ...state, games: undefined, puzzles: undefined });
    if (state.user) setSyncedAt(Date.now());
  }
  const read = () =>
    api<Me>(
      `/me?since=${cursor.current}&puzzlesSince=${puzzles.current.revision}`,
    );
  const refresh = async () => take(await read());

  // Learn who we are, then keep pulling changes from other devices.
  useEffect(() => {
    let live = true;
    const pull = () =>
      document.hidden ||
      read().then(
        (state) => live && take(state),
        () => {},
      );
    void pull();
    const timer = setInterval(pull, signedIn ? 15_000 : 120_000);
    // Coming back to this tab or device, catch up at once.
    const back = () => void pull();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [signedIn]);

  // Hints and first moves can happen without any game changing. Send both
  // parts of a solve together and retry unsent evidence on each account pull.
  const puzzleQueue = useRef(Promise.resolve());
  useEffect(() => {
    if (!account) return;
    const library = puzzles.current;
    const active = () =>
      library === puzzles.current && account === localStorage.libraryOwner;
    const send = async () => {
      if (!active()) return;
      const changes = pendingPuzzles(library.known);
      for (let i = 0; i < changes.length && active(); i += 500) {
        const update = await api<PuzzleUpdate>(
          "/me/puzzles?puzzlesSince=" + library.revision,
          {
            method: "PUT",
            headers: { "x-moku-account": account },
            data: { results: changes.slice(i, i + 500) },
          },
        );
        if (active()) receive(update);
      }
    };
    const push = () => {
      puzzleQueue.current = puzzleQueue.current.then(send).catch(() => {});
    };
    push();
    addEventListener(puzzleChange, push);
    return () => removeEventListener(puzzleChange, push);
  }, [account, me]);

  // Push local changes a moment after they settle. Just after signing in that
  // is every game this browser holds, which is how a guest's games come along.
  const pending = useRef(Promise.resolve());
  function flush() {
    if (!account) return Promise.resolve();
    const send = async () => {
      const changed = games.filter(
        (g) => g.updated > (sent.current.get(g.id) ?? 0),
      );
      for (let i = 0; i < changed.length; i += 40) {
        const batch = changed.slice(i, i + 40);
        await api("/me/games", {
          method: "PUT",
          headers: { "x-moku-account": account },
          data: { games: batch.map(pack) },
        });
        for (const g of batch) sent.current.set(g.id, g.updated);
        setSyncedAt(Date.now());
      }
    };
    return (pending.current = pending.current.then(send, send));
  }
  useEffect(() => {
    if (!account) return;
    const timer = setTimeout(() => void flush().catch(() => {}), 1200);
    return () => clearTimeout(timer);
  }, [games, account]);

  const setCoaching = (coaching: CoachingStatus) =>
    setMe((cur) => (cur ? { ...cur, coaching } : cur));

  return {
    me,
    syncedAt,
    seed,
    place,
    flush,
    setCoaching,
    refresh,
    /** Email a one-time sign-in link. Opening it signs that browser in. */
    async sendLink(email: string) {
      settle(
        await client.signIn.magicLink({
          email,
          callbackURL: "/?signed-in",
          errorCallbackURL: "/?sign-in-failed",
        }),
        "Couldn’t send the link. Check the address and try again.",
      );
    },
    async passkeySignIn() {
      settle(
        await client.signIn.passkey(),
        "That passkey didn’t sign you in. Try again, or use an email link.",
      );
      await refresh();
      track("devices_synced", { how: "passkey" });
    },
    /** A guest makes an account with a passkey and nothing else. */
    async passkeyStart() {
      settle(
        await client.passkey.addPasskey({ name: "Moku", createSession: true }),
        "This device didn’t make a passkey. Try again, or use an email link.",
      );
      await refresh();
      track("devices_synced", { how: "passkey-new" });
    },
    async addPasskey() {
      settle(
        await client.passkey.addPasskey({ name: "Moku" }),
        "Couldn’t add a passkey. If you signed in a while ago, sign out and back in first.",
      );
      await refresh();
    },
    async leave() {
      await api("/me/leave", { method: "POST" });
      sent.current.clear();
      cursor.current = 0;
      await refresh();
    },
    keys: () => api<{ keys: ApiKey[] }>("/me/keys").then((r) => r.keys),
    createKey: (name: string, scopes: string[]) =>
      api<ApiKey>("/me/keys", { data: { name, scopes } }),
    revokeKey: (id: string) => api("/me/keys/" + id, { method: "DELETE" }),
    async startCheckout(plan: "pro" | "master") {
      const res = await api<{ url: string }>("/billing/checkout", {
        data: { plan },
      });
      location.href = res.url;
    },
    async openPortal() {
      const res = await api<{ url: string }>("/billing/portal", { data: {} });
      location.href = res.url;
    },
    async refreshPlan() {
      const res = await api<{ coaching: CoachingStatus }>("/billing/refresh", {
        data: {},
      });
      setCoaching(res.coaching);
    },
    async confirmCheckout(sessionId: string) {
      const res = await api<{ ok: boolean; coaching?: CoachingStatus }>(
        "/billing/confirm",
        { data: { sessionId } },
      );
      if (res.coaching) setCoaching(res.coaching);
      return res.ok;
    },
  };
}

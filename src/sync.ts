// Account state for this browser. A guest keeps everything in local storage.
// Turning on sync, linking a device or signing in stores games in the account
// so rank and history follow the player.
import { useEffect, useRef, useState } from "react";
import { api } from "./online";
import { pack } from "./library";
import { track } from "./signals";
import type { Game } from "./types";

export interface Me {
  account: { since: number; devices: number; signedIn: boolean } | null;
  games?: Game[];
  coach: boolean;
  clerk: string | null;
}
type ClerkSession = { getToken(): Promise<string | null> };
type Clerk = {
  load(): Promise<void>;
  session?: ClerkSession | null;
  openSignIn(options: object): void;
  addListener(fn: (state: { session?: ClerkSession | null }) => void): void;
};

/** Load Clerk's hosted script for this instance and return a session token. */
async function clerkToken(publishableKey: string) {
  const host = atob(publishableKey.split("_")[2]).replace(/\$$/, "");
  const w = window as unknown as { Clerk?: Clerk };
  if (!w.Clerk)
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = `https://${host}/npm/@clerk/clerk-js@5/dist/clerk.browser.js`;
      script.crossOrigin = "anonymous";
      script.dataset.clerkPublishableKey = publishableKey;
      script.onload = () => resolve();
      script.onerror = () => reject(new Error("Sign-in couldn’t load."));
      document.head.appendChild(script);
    });
  const clerk = w.Clerk!;
  await clerk.load();
  if (!clerk.session) {
    clerk.openSignIn({});
    await new Promise<void>((resolve) =>
      clerk.addListener(({ session }) => session && resolve()),
    );
  }
  const token = await clerk.session!.getToken();
  if (!token) throw new Error("Sign-in didn’t finish. Try again.");
  return token;
}

export function useSync(games: Game[], merge: (games: Game[]) => void) {
  const [me, setMe] = useState<Me | null>(null);
  const [syncedAt, setSyncedAt] = useState(0);
  const sent = useRef(new Map<string, number>());
  const cursor = useRef(0);
  const latest = useRef(games);
  latest.current = games;
  const synced = !!me?.account;

  function take(state: Me) {
    for (const g of state.games ?? []) {
      sent.current.set(g.id, Math.max(sent.current.get(g.id) ?? 0, g.updated));
      cursor.current = Math.max(cursor.current, g.updated);
    }
    if (state.games?.length) merge(state.games);
    setMe({ ...state, games: undefined });
    if (state.account) setSyncedAt(Date.now());
  }
  const all = () => ({ games: latest.current.map(pack) });

  // Learn who we are, then keep pulling changes from other devices.
  useEffect(() => {
    let live = true;
    const pull = () =>
      document.hidden ||
      api<Me>("/me?since=" + cursor.current).then(
        (state) => live && take(state),
        () => {},
      );
    void pull();
    const timer = setInterval(pull, synced ? 15_000 : 120_000);
    // Coming back to this tab or device, catch up at once.
    const back = () => void pull();
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [synced]);

  // Push local changes a moment after they settle.
  useEffect(() => {
    if (!synced) return;
    const timer = setTimeout(() => {
      const changed = games.filter(
        (g) => g.updated > (sent.current.get(g.id) ?? 0),
      );
      if (!changed.length) return;
      for (const g of changed) sent.current.set(g.id, g.updated);
      api("/me/games", {
        method: "PUT",
        data: { games: changed.map(pack) },
      }).then(
        () => setSyncedAt(Date.now()),
        () => changed.forEach((g) => sent.current.delete(g.id)),
      );
    }, 1200);
    return () => clearTimeout(timer);
  }, [games, synced]);

  return {
    me,
    syncedAt,
    /** Create an account for this device and upload its games. */
    async start() {
      take(await api<Me>("/me", { data: all() }));
      track("devices_synced", { how: "started" });
    },
    /** A one-time code that links another device to this account. */
    code: () =>
      api<{ code: string; expires: number }>("/me/code", { method: "POST" }),
    async join(code: string) {
      take(await api<Me>("/me/join", { data: { code, ...all() } }));
      track("devices_synced", { how: "code" });
    },
    async signIn() {
      if (!me?.clerk) return;
      const token = await clerkToken(me.clerk);
      take(
        await api<Me>("/me/clerk", {
          data: all(),
          headers: { "x-clerk-token": token },
        }),
      );
      track("devices_synced", { how: "signin" });
    },
    async leave() {
      take(await api<Me>("/me/leave", { method: "POST" }));
      sent.current.clear();
      cursor.current = 0;
    },
  };
}

// Cross-device accounts in D1. A device is known by the hash of its browser
// key. Linking a second device, or signing in with Clerk once it is configured,
// points more devices at the same account so rank and games follow the player.
import type { Game } from "./types";

export const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function code() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(8)),
    (n) => alphabet[n % 32],
  ).join("");
}

type Stored = Omit<Game, "pos"> & { pos: { size: number; moves: number[] } };
const color = (c: unknown) => c === 1 || c === 2;

/** Keep only a well-formed game record; anything else is dropped, not stored. */
export function clean(input: unknown): Stored | null {
  const g = input as Stored;
  if (!g || typeof g !== "object" || !g.pos) return null;
  const { size, moves } = g.pos;
  if (
    typeof g.id !== "string" ||
    !/^[\w-]{1,64}$/.test(g.id) ||
    !["solo", "local", "live", "correspondence"].includes(g.mode) ||
    ![9, 13, 19].includes(size) ||
    !Array.isArray(moves) ||
    moves.length > 800 ||
    !moves.every((m) => Number.isInteger(m) && m >= -1 && m < size * size) ||
    !Number.isFinite(g.updated) ||
    (g.resigned !== undefined && !color(g.resigned))
  )
    return null;
  const record: Stored = {
    id: g.id,
    mode: g.mode,
    pos: { size, moves },
    updated: g.updated,
  };
  if (g.resigned) record.resigned = g.resigned;
  if (g.online && color(g.online.me))
    record.online = {
      me: g.online.me,
      joined: !!g.online.joined,
      deadline: Number.isFinite(g.online.deadline) ? g.online.deadline : null,
      timeout: color(g.online.timeout) ? g.online.timeout : undefined,
    };
  if (Array.isArray(g.moments))
    record.moments = g.moments
      .filter((m) => [m?.ply, m?.best, m?.loss, m?.drop].every(Number.isFinite))
      .slice(0, 80)
      .map(({ ply, best, loss, drop }) => ({ ply, best, loss, drop }));
  return record;
}

export async function accountOf(db: D1Database, seat: string) {
  const row = await db
    .prepare("SELECT account FROM devices WHERE seat = ?")
    .bind(seat)
    .first<{ account: string }>();
  return row?.account ?? null;
}

/** What the player sees about their account, plus games changed since `since`. */
export async function summary(db: D1Database, account: string, since = 0) {
  const [info, devices, games] = await db.batch([
    db
      .prepare("SELECT created, clerk_user FROM accounts WHERE id = ?")
      .bind(account),
    db
      .prepare("SELECT COUNT(*) AS n FROM devices WHERE account = ?")
      .bind(account),
    db
      .prepare(
        "SELECT record FROM games WHERE account = ? AND updated > ? ORDER BY updated DESC LIMIT 400",
      )
      .bind(account, since),
  ]);
  const { created, clerk_user } = info.results[0] as {
    created: number;
    clerk_user: string | null;
  };
  return {
    account: {
      since: created,
      devices: (devices.results[0] as { n: number }).n,
      signedIn: !!clerk_user,
    },
    games: games.results.map((row) =>
      JSON.parse((row as { record: string }).record),
    ) as Stored[],
  };
}

/** Every seat that may act for this device: its own, its account and the
 * other devices linked to that account. Friend games follow the player. */
export async function seatsOf(db: D1Database, seat: string) {
  const { results } = await db
    .prepare(
      "SELECT seat, account FROM devices WHERE account = (SELECT account FROM devices WHERE seat = ?) LIMIT 12",
    )
    .bind(seat)
    .all<{ seat: string; account: string }>();
  const account = results[0]?.account ?? null;
  const others = results.map((row) => row.seat).filter((s) => s !== seat);
  return { account, seats: account ? [account, seat, ...others] : [seat] };
}

/** Start an account for this device. */
export async function open(db: D1Database, seat: string) {
  const id = crypto.randomUUID();
  const now = Date.now();
  await db.batch([
    db
      .prepare("INSERT INTO accounts (id, created) VALUES (?, ?)")
      .bind(id, now),
    db
      .prepare(
        "INSERT OR REPLACE INTO devices (seat, account, joined) VALUES (?, ?, ?)",
      )
      .bind(seat, id, now),
  ]);
  return id;
}

/** Newer copies win, one game at a time. */
export async function store(db: D1Database, account: string, games: unknown[]) {
  const records = games.map(clean).filter((g): g is Stored => !!g);
  if (!records.length) return 0;
  await db.batch(
    records.map((g) =>
      db
        .prepare(
          `INSERT INTO games (account, id, updated, record) VALUES (?1, ?2, ?3, ?4)
           ON CONFLICT (account, id) DO UPDATE SET updated = ?3, record = ?4
           WHERE excluded.updated > games.updated`,
        )
        .bind(account, g.id, g.updated, JSON.stringify(g)),
    ),
  );
  return records.length;
}

export async function invite(db: D1Database, account: string) {
  const link = code();
  const expires = Date.now() + 10 * 60_000;
  await db.batch([
    db
      .prepare("DELETE FROM links WHERE expires < ? OR account = ?")
      .bind(Date.now(), account),
    db
      .prepare("INSERT INTO links (code, account, expires) VALUES (?, ?, ?)")
      .bind(link, account, expires),
  ]);
  return { code: link, expires };
}

/** Point this device at another account and drop an account left with no devices. */
export async function move(db: D1Database, seat: string, account: string) {
  const old = await accountOf(db, seat);
  await db
    .prepare(
      "INSERT OR REPLACE INTO devices (seat, account, joined) VALUES (?, ?, ?)",
    )
    .bind(seat, account, Date.now())
    .run();
  if (old && old !== account) await prune(db, old);
}

async function prune(db: D1Database, account: string) {
  const left = await db
    .prepare("SELECT COUNT(*) AS n FROM devices WHERE account = ?")
    .bind(account)
    .first<{ n: number }>();
  if (left?.n) return;
  await db.batch([
    db.prepare("DELETE FROM games WHERE account = ?").bind(account),
    db.prepare("DELETE FROM links WHERE account = ?").bind(account),
    db.prepare("DELETE FROM accounts WHERE id = ?").bind(account),
  ]);
}

/** Use a one-time code from another device. */
export async function join(db: D1Database, seat: string, link: string) {
  const row = await db
    .prepare(
      "DELETE FROM links WHERE code = ? AND expires > ? RETURNING account",
    )
    .bind(link, Date.now())
    .first<{ account: string }>();
  if (!row) return null;
  await move(db, seat, row.account);
  return row.account;
}

/** Stop syncing this device. The account lives on while another device holds it. */
export async function leave(db: D1Database, seat: string) {
  const account = await accountOf(db, seat);
  if (!account) return;
  await db.prepare("DELETE FROM devices WHERE seat = ?").bind(seat).run();
  await prune(db, account);
}

/** After a verified Clerk sign-in: join that person's account, or attach them to this one. */
export async function signIn(db: D1Database, seat: string, user: string) {
  const known = await db
    .prepare("SELECT id FROM accounts WHERE clerk_user = ?")
    .bind(user)
    .first<{ id: string }>();
  if (known) {
    await move(db, seat, known.id);
    return known.id;
  }
  const mine = (await accountOf(db, seat)) ?? (await open(db, seat));
  await db
    .prepare(
      "UPDATE accounts SET clerk_user = ? WHERE id = ? AND clerk_user IS NULL",
    )
    .bind(user, mine)
    .run();
  return mine;
}

// Clerk session tokens are RS256 JWTs signed by the instance named inside the
// publishable key. Nothing here runs until CLERK_PUBLISHABLE_KEY is set.
export function clerkHost(publishableKey: string) {
  try {
    const host = atob(publishableKey.split("_")[2] ?? "").replace(/\$$/, "");
    return /^[a-z0-9.-]+$/.test(host) ? host : null;
  } catch {
    return null;
  }
}
const decode = (part: string) =>
  Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) =>
    c.charCodeAt(0),
  );
let keys: { host: string; at: number; jwks: JsonWebKey[] } | undefined;
export async function clerkUser(
  publishableKey: string | undefined,
  token: string | null,
  load: typeof fetch = fetch,
  now = Date.now(),
) {
  const host = publishableKey && clerkHost(publishableKey);
  const parts = token?.split(".");
  if (!host || parts?.length !== 3) return null;
  try {
    const header = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(decode(parts[1])));
    if (header.alg !== "RS256") return null;
    if (keys?.host !== host || now - keys.at > 3_600_000) {
      const response = await load("https://" + host + "/.well-known/jwks.json");
      keys = {
        host,
        at: now,
        jwks: ((await response.json()) as { keys: JsonWebKey[] }).keys,
      };
    }
    const jwk = keys.jwks.find(
      (k) => (k as { kid?: string }).kid === header.kid,
    );
    if (!jwk) return null;
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      decode(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1]),
    );
    const seconds = now / 1000;
    if (
      !valid ||
      claims.iss !== "https://" + host ||
      !(claims.exp > seconds) ||
      claims.nbf > seconds + 5 ||
      typeof claims.sub !== "string"
    )
      return null;
    return claims.sub as string;
  } catch {
    return null;
  }
}

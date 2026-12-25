// A signed-in player's games in D1, and the browsers they have signed in on.
// A browser is known only by the hash of its key; remembering which player it
// belongs to lets friend games follow them from one device to the next.
import type { Stored } from "./types";
import { rulesOf, validRules } from "./go";
import { moveChecks } from "./skills";
import { habitSummary } from "./habits";

export const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function code() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(8)),
    (n) => alphabet[n % 32],
  ).join("");
}

const color = (c: unknown) => c === 1 || c === 2;

/** Keep only a well-formed game record; anything else is dropped, not stored. */
export function clean(input: unknown): Stored | null {
  const g = input as Stored;
  if (!g || typeof g !== "object" || !g.pos) return null;
  const { size, moves, handicap, komi } = g.pos;
  if (
    typeof g.id !== "string" ||
    !/^[\w-]{1,64}$/.test(g.id) ||
    !["solo", "local", "live", "correspondence"].includes(g.mode) ||
    ![9, 13, 19].includes(size) ||
    !Array.isArray(moves) ||
    moves.length > 800 ||
    !moves.every((m) => Number.isInteger(m) && m >= -1 && m < size * size) ||
    !Number.isFinite(g.updated) ||
    (g.resigned !== undefined && !color(g.resigned)) ||
    !validRules(handicap, komi)
  )
    return null;
  const record: Stored = {
    id: g.id,
    mode: g.mode,
    pos: { size, moves, ...rulesOf({ handicap, komi }) },
    updated: g.updated,
  };
  if (g.mode === "solo" && g.side === 2) record.side = 2;
  if (Number.isFinite(g.started)) record.started = g.started;
  if (
    (g.mode === "solo" || g.mode === "local") &&
    moves.at(-1) === -1 &&
    moves.at(-2) === -1 &&
    !g.resigned
  ) {
    if (g.scoring === true) record.scoring = true;
    else if (
      Array.isArray(g.dead) &&
      g.dead.length <= size * size &&
      g.dead.every((i) => Number.isInteger(i) && i >= 0 && i < size * size)
    )
      record.dead = g.dead;
  }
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
  const checks = moveChecks(g);
  if (checks.length) record.checks = checks;
  return record;
}

/** Every seat that may act for this browser: its own, the player signed in
 * on it and that player's other browsers. Friend games follow the player. */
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

/** This browser now belongs to this player. */
export const bind = (db: D1Database, seat: string, account: string) =>
  db
    .prepare(
      "INSERT OR REPLACE INTO devices (seat, account, joined) VALUES (?, ?, ?)",
    )
    .bind(seat, account, Date.now())
    .run();

/** Signed out: the browser is a guest's again. */
export const unbind = (db: D1Database, seat: string) =>
  db.prepare("DELETE FROM devices WHERE seat = ?").bind(seat).run();

/** A player's games changed since `since`, newest first. */
export async function games(db: D1Database, account: string, since = 0) {
  const { results } = await db
    .prepare(
      "SELECT record FROM games WHERE account = ? AND updated > ? ORDER BY updated DESC LIMIT 400",
    )
    .bind(account, since)
    .all<{ record: string }>();
  return results.map((row) => JSON.parse(row.record) as Stored);
}

/** Newer copies win, one game at a time. */
export async function store(db: D1Database, account: string, games: unknown[]) {
  const records = games.map(clean).filter((g): g is Stored => !!g);
  if (!records.length) return 0;
  await db.batch(
    records.map((g) =>
      db
        .prepare(
          `INSERT INTO games (account, id, updated, record, habits) VALUES (?1, ?2, ?3, ?4, ?5)
           ON CONFLICT (account, id) DO UPDATE SET updated = ?3, record = ?4, habits = ?5
           WHERE excluded.updated > games.updated`,
        )
        .bind(account, g.id, g.updated, JSON.stringify(g), habitSummary(g)),
    ),
  );
  return records.length;
}

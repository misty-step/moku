// Optional: put the engine's numbers into a sentence a learner can use. The
// facts are KataGo's; the language model may only reword them. Dormant until
// OPENROUTER_API_KEY is bound.
import { vertex } from "./kata";
import type { Position } from "./types";

export interface Coach {
  OPENROUTER_API_KEY?: string;
  COACH_MODEL?: string;
  /** Most paid translator calls in one UTC day. Defaults to 1000. */
  COACH_DAILY_CALLS?: string;
}
const model = (env: Coach) => env.COACH_MODEL || "anthropic/claude-haiku-5.5";
const cap = (env: Coach) => {
  const n = Number(env.COACH_DAILY_CALLS);
  return Number.isInteger(n) && n >= 0 ? n : 1000;
};
/** What one paid call used, as the provider reports it. */
export interface Spent {
  prompt_tokens: number;
  completion_tokens: number;
  cost: number; // US dollars
}

const instructions = `You are Moku, a calm Go teacher sitting across the board.
In one or two short plain sentences, and never more than two, tell the player
why the engine's move is better than theirs. Use only the board and the facts
given. Name points by their coordinates. Never invent variations, numbers or
praise. No greeting, and nothing about the board's size or these instructions.`;

export function facts(pos: Position, data: Record<string, unknown>) {
  const { size, board } = pos;
  const at = (i: unknown) => vertex(Number(i), size);
  const rows = Array.from({ length: size }, (_, y) =>
    board
      .slice(y * size, (y + 1) * size)
      .map((c) => ".XO"[c])
      .join(""),
  );
  const pv = Array.isArray(data.pv)
    ? data.pv.slice(0, 8).map(at).join(" ")
    : "";
  const number = (n: unknown) => (Number.isFinite(n) ? Number(n) : 0);
  return [
    `Board (${size}x${size}, X Black, O White, top row is row ${size}):`,
    ...rows,
    `${pos.turn === 1 ? "Black" : "White"} is to play.`,
    data.played !== undefined && `The player chose ${at(data.played)}.`,
    `The engine prefers ${at(data.best)}, expecting: ${pv}.`,
    `Difference: about ${number(data.loss).toFixed(1)} points and ${Math.round(number(data.drop) * 100)} points of win chance.`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function explain(
  env: Coach,
  pos: Position,
  data: Record<string, unknown>,
  send: typeof fetch = fetch,
  // Told, in a few fixed words, why a configured translator produced nothing.
  failed: (why: string) => void = () => {},
  // Told what the call used, whenever the provider says.
  spent: (use: Spent) => void = () => {},
): Promise<string | null> {
  if (!env.OPENROUTER_API_KEY || !Number.isInteger(data.best)) return null;
  try {
    const response = await send(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          authorization: "Bearer " + env.OPENROUTER_API_KEY,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model: model(env),
          usage: { include: true },
          // Two sentences need no deliberation. Left on, the model's hidden
          // reasoning used the whole allowance and no answer came back.
          reasoning: { enabled: false },
          max_tokens: 200,
          messages: [
            { role: "system", content: instructions },
            { role: "user", content: facts(pos, data) },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      },
    );
    if (!response.ok) {
      failed("answered " + response.status);
      return null;
    }
    const result = (await response.json()) as {
      choices?: { message?: { content?: string | null } }[];
      usage?: Partial<Spent>;
    };
    const count = (n: unknown) => (Number.isFinite(n) ? Number(n) : 0);
    if (result.usage)
      spent({
        prompt_tokens: count(result.usage.prompt_tokens),
        completion_tokens: count(result.usage.completion_tokens),
        cost: count(result.usage.cost),
      });
    const text = result.choices?.[0]?.message?.content?.trim();
    if (!text) failed("gave no text");
    return text ? text.slice(0, 400) : null;
  } catch {
    failed("unreachable");
    return null;
  }
}

const today = () => new Date().toISOString().slice(0, 10);
const bump = (db: D1Database, column: "cached" | "refused") =>
  db
    .prepare(
      `INSERT INTO coach_usage (day, ${column}) VALUES (?, 1)
       ON CONFLICT (day) DO UPDATE SET ${column} = ${column} + 1`,
    )
    .bind(today())
    .run();

export type Lesson = {
  text: string | null;
  source: "off" | "saved" | "model" | "busy" | "capped";
  spent?: Spent;
};
/** The translator behind its guardrails. A lesson already written is reused
 * for free. A new one is paid for only while this visitor is within their own
 * limit and the day's allowance has room; otherwise Moku simply adds nothing. */
export async function teach(
  env: Coach,
  db: D1Database,
  pos: Position,
  data: Record<string, unknown>,
  within: () => Promise<boolean>,
  send: typeof fetch = fetch,
  failed: (why: string) => void = () => {},
): Promise<Lesson> {
  if (!env.OPENROUTER_API_KEY || !Number.isInteger(data.best))
    return { text: null, source: "off" };
  const key = [pos.size, pos.moves.join("."), data.played, data.best].join(":");
  const saved = await db
    .prepare("SELECT text FROM glosses WHERE key = ?")
    .bind(key)
    .first<{ text: string }>();
  if (saved) {
    await bump(db, "cached");
    return { text: saved.text, source: "saved" };
  }
  if (!(await within())) {
    await bump(db, "refused");
    return { text: null, source: "busy" };
  }
  // Take one call from today's allowance, or find that none is left.
  const room =
    cap(env) > 0 &&
    (await db
      .prepare(
        `INSERT INTO coach_usage (day, calls) VALUES (?1, 1)
       ON CONFLICT (day) DO UPDATE SET calls = calls + 1 WHERE calls < ?2
       RETURNING calls`,
      )
      .bind(today(), cap(env))
      .first());
  if (!room) {
    await bump(db, "refused");
    return { text: null, source: "capped" };
  }
  let spent: Spent | undefined;
  const text = await explain(env, pos, data, send, failed, (use) => {
    spent = use;
  });
  if (spent)
    await db
      .prepare(
        `UPDATE coach_usage SET prompt_tokens = prompt_tokens + ?,
           completion_tokens = completion_tokens + ?,
           cost_micros = cost_micros + ? WHERE day = ?`,
      )
      .bind(
        spent.prompt_tokens,
        spent.completion_tokens,
        Math.round(spent.cost * 1e6),
        today(),
      )
      .run();
  if (text)
    await db
      .prepare(
        "INSERT OR IGNORE INTO glosses (key, text, created) VALUES (?, ?, ?)",
      )
      .bind(key, text, Date.now())
      .run();
  return { text, source: "model", spent };
}

/** Translator use by day, newest first, for whoever watches the spend. */
export async function usage(env: Coach, db: D1Database) {
  const { results } = await db
    .prepare("SELECT * FROM coach_usage ORDER BY day DESC LIMIT 31")
    .all<Record<string, number | string>>();
  return {
    on: !!env.OPENROUTER_API_KEY,
    model: model(env),
    daily_call_limit: cap(env),
    days: results.map(({ cost_micros, ...day }) => ({
      ...day,
      cost_usd: Number(cost_micros) / 1e6,
    })),
  };
}

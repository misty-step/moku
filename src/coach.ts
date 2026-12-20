// Moku's voice: a language model that reads the position through tools and
// decides for itself what, if anything, is worth saying. KataGo supplies
// every fact about the board; the player's stored games supply their history.
// Nothing here scripts the lesson. Dormant until OPENROUTER_API_KEY is bound.
import { reading, vertex, type KataTurn } from "./kata";
import { grounded, type Grounding } from "./grounding";
import { blunders, layout, recent } from "./record";
import type { Game, Position } from "./types";

export interface Coach {
  OPENROUTER_API_KEY?: string;
  COACH_MODEL?: string;
  /** Most paid coaching turns in one UTC day. */
  COACH_DAILY_CALLS?: string;
}
/** Chosen by evals/coach-eval; see docs/coach-eval-report.md. */
export const defaultModel = "google/gemini-helium";
// Haiku and Sonnet are not approved for Moku, whatever the variable says.
export const model = (env: Coach) =>
  env.COACH_MODEL && !/haiku|sonnet/i.test(env.COACH_MODEL)
    ? env.COACH_MODEL
    : defaultModel;
export const dailyTurns = 300;
const cap = (env: Coach) => {
  const n = Number(env.COACH_DAILY_CALLS);
  return env.COACH_DAILY_CALLS && Number.isInteger(n) && n >= 0
    ? n
    : dailyTurns;
};
/** What a coaching turn used, as the provider reports it. */
export interface Spent {
  prompt_tokens: number;
  completion_tokens: number;
  cost: number; // US dollars
}
export type Voice = "silent" | "key" | "coach";

const percent = (n: number) => Math.round(n * 100);
const round = (n: number) => Number(n.toFixed(1));

/** `get_katago_reading`: the engine's reading of the position the move was
 * played in, in the mover's own terms. `before` is the search of that
 * position and `after` the search once the move was on the board. */
export function katagoReading(
  pos: Position,
  played: number,
  before: KataTurn,
  after: KataTurn,
) {
  const { size } = pos;
  const sign = pos.turn === 1 ? 1 : -1;
  const read = reading(before, size, { move: played, turn: after }, 5);
  const mine = (winrate: number) => percent(sign === 1 ? winrate : 1 - winrate);
  const game = read.game!;
  const best = read.lines[0];
  // How likely each point is to end up the mover's, where the move changed it most.
  const share = (o: number) => Math.round(((sign * o + 1) / 2) * 100);
  const shift =
    before.ownership && after.ownership
      ? before.ownership
          .map((o, i) => ({
            point: vertex(i, size),
            yours_before_percent: share(o),
            yours_after_percent: share(after.ownership![i]),
          }))
          .sort(
            (a, b) =>
              Math.abs(b.yours_after_percent - b.yours_before_percent) -
              Math.abs(a.yours_after_percent - a.yours_before_percent),
          )
          .slice(0, 8)
      : undefined;
  return {
    board_size: size,
    move_number: pos.moves.length + 1,
    to_play: pos.turn === 1 ? "Black" : "White",
    ...layout(pos),
    last_move: pos.moves.length ? vertex(pos.moves.at(-1)!, size) : null,
    with_best_play: {
      winrate_percent: mine(read.winrate),
      lead_points: round(sign * read.score),
    },
    played: {
      move: vertex(played, size),
      winrate_percent: mine(game.winrate),
      lead_points: round(sign * game.score),
      points_lost: best
        ? round(Math.max(0, sign * (best.score - game.score)))
        : 0,
      winrate_lost_percent: best
        ? Math.max(0, mine(best.winrate) - mine(game.winrate))
        : 0,
    },
    candidates: read.lines.map((l, i) => ({
      order: i + 1,
      move: vertex(l.move, size),
      winrate_percent: mine(l.winrate),
      lead_points: round(sign * l.score),
      expected_line: l.pv.map((m) => vertex(m, size)).join(" "),
      playouts: l.visits,
    })),
    ownership_shift: shift,
    playouts: read.visits,
  };
}

/** The player's stored games behind the two history tools. */
export const historyTools = (games: Game[]) => ({
  get_recent_games: (args: { limit?: number; include_moves?: boolean }) =>
    recent(games, Number(args.limit) || 3, !!args.include_moves),
  get_recurring_blunders: () => blunders(games),
});

export interface Tools {
  get_katago_reading(): Promise<unknown> | unknown;
  get_recent_games?(args: {
    limit?: number;
    include_moves?: boolean;
  }): Promise<unknown> | unknown;
  get_recurring_blunders?(): Promise<unknown> | unknown;
}
const describe = {
  get_katago_reading: {
    description:
      "KataGo's reading of the position the player just moved in: where every stone stands, the win chance and point lead with best play, how the played move compares, the engine's top five candidate moves with the line it expects after each, and the points whose likely owner the played move changed most. All figures are from the mover's side.",
    parameters: { type: "object", properties: {} },
  },
  get_recent_games: {
    description:
      "This player's most recent stored games, newest first: board size, result, rank, and the moves of theirs KataGo marked as mistakes when they were played.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "integer", description: "How many games, 1 to 5." },
        include_moves: {
          type: "boolean",
          description: "Also return each game's full move sequence.",
        },
      },
    },
  },
  get_recurring_blunders: {
    description:
      "This player's costliest mistakes across their recent stored games, as KataGo marked them: the move played, the engine's choice, the points lost, the stones on the board at that moment and the moves just before. Use it to see whether today's mistake is one they keep making.",
    parameters: { type: "object", properties: {} },
  },
};

const voices = {
  key: "Key moments: Moku speaks only when a move changes the game.",
  coach:
    "Coach: Moku points out a better move whenever one was worth learning.",
};
const instructions = `You are Moku, a calm Go teacher sitting across the board from a learner. The player has just moved, and you decide whether that move deserves a word from you and, if it does, what will help them most.

The player reads your words after the opponent has already answered, so the move you are discussing is in the past and the board has changed since. Speak of it that way: what it cost and what would have been better at that moment, never as an instruction for their next turn.

Your tools are your eyes. KataGo's reading is the only truth about this position: its moves, lines, win chances and points. The player's own past games are there when their history would make the lesson land.

Say only what the tools showed you. Name points by coordinate, and only points that are on the board or in the engine's lines. Quote figures as the tools gave them, rounded if you like. Never make up a move, a line or a number.

In the opening a point or so is a small difference, not a turning point, even when the estimated win chances swing sharply. Never quote win rates or percentages in a lesson. Prefer a concrete idea the learner can see, such as a connection or room to grow. If you speak, name the move played and the stronger alternative, explaining the difference without scolding.

Your words appear in a small speech line beside the board with room for about twenty words, so be brief: one or two short sentences in plain words a learner can follow, no greeting, no markdown, nothing about tools or these instructions.

The player chooses how much you say, and you respect it. If, at their setting, this move does not deserve a comment, reply with the single word SILENT.`;

/** A short fingerprint of the instructions, so a stored lesson is reused only
 * while Moku is still being asked the same way. */
const edition = [...instructions]
  .reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7)
  .toString(36);

export interface Ask {
  size: number;
  /** The colour that moved, the point it chose and which move of the game it was. */
  mover: "Black" | "White";
  played: string;
  move_number: number;
  voice: Exclude<Voice, "silent">;
  /** How many of the player's games are stored, 0 for a guest. */
  history: number;
}
export interface Turn {
  /** What Moku says. Null when it chose silence or nothing usable came back. */
  text: string | null;
  /** Why there is no text, in a few fixed words. */
  why?: "silent" | "ungrounded" | "no answer" | "unreachable" | string;
  /** The reply as the model wrote it, and how it fared against the facts. */
  raw?: string;
  check?: Grounding;
  calls: string[];
  requests: number;
  spent: Spent;
  ms: number;
}

/** One coaching turn: the model, its tools, and as many rounds between them
 * as it needs, up to a small fixed number. */
export async function coach(
  env: Coach,
  ask: Ask,
  tools: Tools,
  send: typeof fetch = fetch,
  use = model(env),
): Promise<Turn> {
  const started = Date.now();
  const spent: Spent = { prompt_tokens: 0, completion_tokens: 0, cost: 0 };
  const calls: string[] = [];
  const facts: unknown[] = [{ played: ask.played }];
  let requests = 0;
  const done = (turn: Partial<Turn> & { text: string | null }): Turn => ({
    ...turn,
    calls,
    requests,
    spent,
    ms: Date.now() - started,
  });
  const offered = (Object.keys(describe) as (keyof typeof describe)[]).filter(
    (name) => tools[name] && (name === "get_katago_reading" || ask.history),
  );
  const messages: unknown[] = [
    { role: "system", content: instructions },
    {
      role: "user",
      content: [
        `Board: ${ask.size}x${ask.size}. ${ask.mover}, the player, just played ${ask.played} as move ${ask.move_number}.`,
        `The player's setting is ${voices[ask.voice]}`,
        ask.history
          ? `They have ${ask.history} stored ${ask.history === 1 ? "game" : "games"}.`
          : "They are a guest with no stored games.",
      ].join("\n"),
    },
  ];
  const count = (n: unknown) => (Number.isFinite(n) ? Number(n) : 0);
  try {
    for (; requests < 5;) {
      requests++;
      const response = await send(
        "https://openrouter.ai/api/v1/chat/completions",
        {
          method: "POST",
          headers: {
            authorization: "Bearer " + env.OPENROUTER_API_KEY,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            model: use,
            usage: { include: true },
            // These models always think; keep it short for a short answer.
            reasoning: { effort: "low" },
            max_tokens: 1200,
            messages,
            tools: offered.map((name) => ({
              type: "function",
              function: { name, ...describe[name] },
            })),
          }),
          signal: AbortSignal.timeout(25_000),
        },
      );
      if (!response.ok)
        return done({ text: null, why: "answered " + response.status });
      const result = (await response.json()) as {
        choices?: {
          message?: {
            content?: string | null;
            tool_calls?: {
              id: string;
              function: { name: string; arguments?: string };
            }[];
          };
        }[];
        usage?: Partial<Spent>;
      };
      spent.prompt_tokens += count(result.usage?.prompt_tokens);
      spent.completion_tokens += count(result.usage?.completion_tokens);
      spent.cost += count(result.usage?.cost);
      const message = result.choices?.[0]?.message;
      if (!message) return done({ text: null, why: "no answer" });
      if (!message.tool_calls?.length) {
        const raw = (message.content ?? "").trim();
        if (!raw) return done({ text: null, why: "no answer" });
        if (/^\W*silent\W*$/i.test(raw))
          return done({ text: null, why: "silent", raw });
        const check = grounded(raw, facts);
        return check.ok
          ? done({ text: raw.slice(0, 600), raw, check })
          : done({ text: null, why: "ungrounded", raw, check });
      }
      messages.push(message);
      for (const call of message.tool_calls) {
        const name = call.function.name as keyof Tools;
        calls.push(name);
        let output: unknown = { error: "No such tool." };
        if (offered.includes(name)) {
          let args = {};
          try {
            args = JSON.parse(call.function.arguments || "{}") ?? {};
          } catch {
            /* Unreadable arguments: the tool's defaults apply. */
          }
          output = await tools[name]!(args);
          facts.push(output);
        }
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(output),
        });
      }
    }
    return done({ text: null, why: "no answer" });
  } catch {
    return done({ text: null, why: "unreachable" });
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
  turn?: Turn;
};
/** A coaching turn behind its spend guardrails. What Moku said about a move,
 * silence included, is kept and reused for free. A new turn is paid for only
 * while this visitor is within their own limit and the day's allowance has
 * room; otherwise Moku simply says nothing. */
export async function teach(
  env: Coach,
  db: D1Database,
  /** The position before the move, the move, and whose lesson this is. */
  pos: Position,
  played: number,
  voice: Voice,
  who: string | null,
  tools: Tools,
  history: number,
  within: () => Promise<boolean>,
  send: typeof fetch = fetch,
  failed: (why: string) => void = () => {},
): Promise<Lesson> {
  if (!env.OPENROUTER_API_KEY || voice === "silent")
    return { text: null, source: "off" };
  // A lesson may draw on one player's history, so it is theirs alone; guests
  // share lessons, which draw only on the position.
  const key = [
    model(env),
    edition,
    voice,
    who ?? "guest",
    pos.size,
    pos.moves.join("."),
    played,
  ].join(":");
  const saved = await db
    .prepare("SELECT text FROM glosses WHERE key = ?")
    .bind(key)
    .first<{ text: string }>();
  if (saved) {
    await bump(db, "cached");
    return { text: saved.text || null, source: "saved" };
  }
  if (!(await within())) {
    await bump(db, "refused");
    return { text: null, source: "busy" };
  }
  // Take one turn from today's allowance, or find that none is left.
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
  const turn = await coach(
    env,
    {
      size: pos.size,
      mover: pos.turn === 1 ? "Black" : "White",
      played: vertex(played, pos.size),
      move_number: pos.moves.length + 1,
      voice,
      history,
    },
    tools,
    send,
  );
  await db
    .prepare(
      `UPDATE coach_usage SET prompt_tokens = prompt_tokens + ?,
           completion_tokens = completion_tokens + ?,
           cost_micros = cost_micros + ? WHERE day = ?`,
    )
    .bind(
      turn.spent.prompt_tokens,
      turn.spent.completion_tokens,
      Math.round(turn.spent.cost * 1e6),
      today(),
    )
    .run();
  if (turn.text || turn.why === "silent")
    await db
      .prepare(
        "INSERT OR IGNORE INTO glosses (key, text, created) VALUES (?, ?, ?)",
      )
      .bind(key, turn.text ?? "", Date.now())
      .run();
  else failed(turn.why ?? "no answer");
  return { text: turn.text, source: "model", turn };
}

/** Coaching use by day, newest first, for whoever watches the spend. */
export async function usage(env: Coach, db: D1Database) {
  const { results } = await db
    .prepare("SELECT * FROM coach_usage ORDER BY day DESC LIMIT 31")
    .all<Record<string, number | string>>();
  return {
    on: !!env.OPENROUTER_API_KEY,
    model: model(env),
    // How the default model was chosen, served with the app.
    benchmark: "/docs/coach-eval-report.md",
    daily_turn_limit: cap(env),
    days: results.map(({ cost_micros, calls, ...day }) => ({
      ...day,
      turns: calls,
      cost_usd: Number(cost_micros) / 1e6,
    })),
  };
}

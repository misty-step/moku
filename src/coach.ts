// Optional: put the engine's numbers into a sentence a learner can use. The
// facts are KataGo's; the language model may only reword them. Dormant until
// OPENROUTER_API_KEY is bound.
import { vertex } from "./kata";
import type { Position } from "./types";

export interface Coach {
  OPENROUTER_API_KEY?: string;
  COACH_MODEL?: string;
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
          model: env.COACH_MODEL || "anthropic/claude-haiku-5.5",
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
    };
    const text = result.choices?.[0]?.message?.content?.trim();
    if (!text) failed("gave no text");
    return text ? text.slice(0, 400) : null;
  } catch {
    failed("unreachable");
    return null;
  }
}

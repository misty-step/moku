// Moku the teacher, as the browser knows it: ask the engine for a move or a
// reading, and ask the coach what it makes of a move.
import type { CoachingStatus } from "./billing";
import { play, rulesOf } from "./go";
import { api, browserKey } from "./online";
import type { Cell, Position, Read, Verdict } from "./types";

export type Voice = "silent" | "quiet" | "key" | "coach";
export const voices: { id: Voice; name: string; about: string }[] = [
  {
    id: "silent",
    name: "Silent",
    about: "No automatic comments or reminders.",
  },
  {
    id: "quiet",
    name: "Quiet",
    about: "Only coach when I ask.",
  },
  {
    id: "key",
    name: "Key moments",
    about: "Moku speaks only when a move changes the game.",
  },
  {
    id: "coach",
    name: "Every move",
    about: "Check each move for a lesson.",
  },
];

const position = (p: Position) => ({
  size: p.size,
  moves: p.moves,
  ...rulesOf(p),
});

/** Start the engine early so the first move doesn't wait for it. */
export function wake() {
  return api<{ ready: boolean }>("/moku/wake", { method: "POST" }).catch(
    () => null,
  );
}

/** Moku's reply at this grade, with its verdict on the move that came before. */
export function reply(p: Position, grade: number) {
  return api<{ move: number; you?: Verdict }>("/moku/move", {
    data: { ...position(p), grade },
    timeout: 75_000,
  });
}

/** Ask Moku: the engine's candidates, lines and territory for this position. */
export function ask(p: Position, next?: number) {
  return api<Read>("/moku/ask", {
    data: { ...position(p), next },
    timeout: 75_000,
  });
}

/** What Moku has to say about a move, if anything. `p` is the position the
 * move was played in. Null when Moku stays quiet or has no voice here. */
export function gloss(
  p: Position,
  played: number,
  about: { voice: Voice; game: string; grade: number; level?: number },
  signal: AbortSignal,
) {
  return api<{ text: string | null; coaching?: CoachingStatus }>(
    "/moku/explain",
    {
      data: { ...position(p), played, passive: true, ...about },
      timeout: 60_000,
      signal,
    },
  );
}

export interface StreamDoneMeta {
  why?: string;
  code?: string;
  notice?: string;
  resetAt?: string;
  coaching?: CoachingStatus;
}

export interface StreamHandlers {
  onStatus?: (phase: string, label: string) => void;
  onDelta?: (chunk: string) => void;
  onDone?: (text: string | null, meta?: StreamDoneMeta) => void;
  signal?: AbortSignal;
}

/** Stream Moku's explanation for a reviewed move or a live Ask Moku hint via SSE. */
export async function streamGloss(
  p: Position,
  options: { played?: number; voice: Voice; game: string; level?: number },
  handlers: StreamHandlers,
): Promise<string | null> {
  const payload = {
    ...position(p),
    ...options,
    stream: true,
  };
  try {
    const response = await fetch("/api/moku/explain", {
      method: "POST",
      headers: {
        authorization: "Bearer " + browserKey(),
        "content-type": "application/json",
        accept: "text/event-stream",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      signal: handlers.signal,
    });
    if (!response.ok) {
      handlers.onDone?.(null);
      return null;
    }
    const type = response.headers.get("content-type") ?? "";
    if (!type.includes("text/event-stream") || !response.body) {
      const json = (await response.json().catch(() => null)) as {
        text?: string | null;
        code?: string;
        notice?: string;
        resetAt?: string;
        coaching?: CoachingStatus;
      } | null;
      const text = json?.text ?? null;
      if (text) handlers.onDelta?.(text);
      handlers.onDone?.(text, {
        code: json?.code,
        notice: json?.notice,
        resetAt: json?.resetAt,
        coaching: json?.coaching,
      });
      return text;
    }
    // Chrome on HTTP/3 often logs a stream read by hand as aborted, even after
    // its last byte. A copy read to the end by the browser itself closes cleanly.
    const drained = response
      .clone()
      .text()
      .catch(() => {});
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buf = "";
    let finalText: string | null = null;
    let sawDone = false;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, sep);
        buf = buf.slice(sep + 2);
        let data = "";
        for (const rawLine of block.split("\n")) {
          if (rawLine.startsWith("data:")) data += rawLine.slice(5).trim();
        }
        if (!data) continue;
        try {
          const ev = JSON.parse(data) as {
            type: string;
            phase?: string;
            label?: string;
            text?: string | null;
            why?: string;
            code?: string;
            notice?: string;
            resetAt?: string;
            coaching?: CoachingStatus;
          };
          if (ev.type === "status" && ev.label)
            handlers.onStatus?.(ev.phase ?? "reading", ev.label);
          else if (ev.type === "delta" && ev.text) handlers.onDelta?.(ev.text);
          else if (ev.type === "done") {
            sawDone = true;
            finalText = ev.text ?? null;
            handlers.onDone?.(finalText, {
              why: ev.why,
              code: ev.code,
              notice: ev.notice,
              resetAt: ev.resetAt,
              coaching: ev.coaching,
            });
          }
        } catch {
          /* Ignore malformed keepalive chunk. */
        }
      }
    }
    await drained;
    if (!sawDone) handlers.onDone?.(finalText);
    return finalText;
  } catch {
    if (!handlers.signal?.aborted) handlers.onDone?.(null);
    return null;
  }
}

/** A move the record keeps as a moment: it cost two points or 6% of the win
 * chance by the engine's count. */
export const worthNoting = (v: Verdict) => v.loss >= 2 || v.drop >= 0.06;
export const about = (n: number) =>
  n < 1.5 ? "about a point" : "about " + Math.round(n) + " points";

/** A stone of the variation on the board: its order, colour and whether it is
 * the step being shown. */
export interface LineStone {
  num: number;
  color: Cell;
  current?: boolean;
}

export interface VariationStep {
  move: number;
  num: number;
  color: Cell;
}

/** A sequence from `p`, numbered and coloured in turn. */
export const numbered = (p: Position, moves: number[]): VariationStep[] =>
  moves.map((move, i) => ({
    move,
    num: i + 1,
    color: (i % 2 ? 3 - p.turn : p.turn) as Cell,
  }));

/** The board after the first `count` moves of a sequence, played legally so
 * captures come off, and the numbered stones still standing on it. */
export function playLine(p: Position, steps: VariationStep[], count: number) {
  let pos = p;
  const line = new Map<number, LineStone>();
  for (const s of steps.slice(0, count)) {
    const next = play(pos, s.move);
    if (!next) break;
    pos = next;
    if (s.move >= 0)
      line.set(s.move, {
        num: s.num,
        color: s.color,
        current: s.num === count,
      });
  }
  for (const i of line.keys()) if (!pos.board[i]) line.delete(i);
  return { pos, line };
}

/** The playable sequence of a candidate, capped for legibility. */
export function variationSteps(
  read: Read,
  pick: number,
  p: Position,
  limit = 8,
): VariationStep[] {
  const chosen = read.lines[pick] ?? read.lines[0];
  if (!chosen) return [];
  const raw = chosen.pv.length ? chosen.pv : [chosen.move];
  return numbered(p, raw.slice(0, limit));
}

/** What Ask Moku draws: the chosen variation up to `step`, and letters on the
 * candidates not yet played. */
export function stepOverlay(
  read: Read,
  pick: number,
  p: Position,
  step: number,
  limit = 8,
): {
  boardPos: Position;
  marks: Map<number, string>;
  line: Map<number, LineStone>;
  steps: VariationStep[];
} {
  const steps = variationSteps(read, pick, p, limit);
  const clamped = Math.max(0, Math.min(step, steps.length));
  const { pos, line } = playLine(p, steps, clamped);
  const marks = new Map<number, string>();
  read.lines.forEach((l, i) => {
    if (l.move >= 0 && !line.has(l.move) && !pos.board[l.move])
      marks.set(l.move, "ABC"[i]);
  });
  return { boardPos: pos, marks, line, steps };
}

// Moku the teacher, as the browser knows it: ask the engine for a move or a
// reading, and ask the coach what it makes of a move.
import type { CoachingStatus } from "./billing";
import { play } from "./go";
import { api, browserKey } from "./online";
import type { LineStone } from "./Board";
import type { Cell, Position, Read, Verdict } from "./types";

export type Voice = "silent" | "key" | "coach";
export const voices: { id: Voice; name: string; about: string }[] = [
  { id: "silent", name: "Silent", about: "Moku plays without comment." },
  {
    id: "key",
    name: "Key moments",
    about: "Moku speaks only when a move changes the game.",
  },
  {
    id: "coach",
    name: "Coach",
    about: "Moku points out a better move whenever one was worth learning.",
  },
];

const letters = "ABCDEFGHJKLMNOPQRST";
export const point = (i: number, size: number) =>
  i === -1 ? "Pass" : letters[i % size] + (size - Math.floor(i / size));

/** Convert a board coordinate like "D4" back to a 0-based board index, or null if off-board. */
export function pointIndex(coord: string, size: number): number | null {
  const m = /^([A-HJ-T])(1[0-9]|[1-9])$/.exec(coord.toUpperCase());
  if (!m) return null;
  const x = letters.indexOf(m[1]);
  const row = Number(m[2]);
  if (x < 0 || x >= size || row < 1 || row > size) return null;
  return (size - row) * size + x;
}

const position = (p: Position) => ({ size: p.size, moves: p.moves });

/** Start the engine early so the first move doesn't wait for it. */
export function wake() {
  return api<{ ready: boolean }>("/moku/wake", { method: "POST" }).catch(
    () => ({ ready: false }),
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
  voice: Voice,
  game: string,
  onCoaching?: (coaching: CoachingStatus) => void,
  signal?: AbortSignal,
) {
  return api<{ text: string | null; coaching?: CoachingStatus }>(
    "/moku/explain",
    {
      data: { ...position(p), played, voice, game },
      timeout: 60_000,
      signal,
    },
  ).then(
    (r) => {
      if (r.coaching) onCoaching?.(r.coaching);
      return r.text;
    },
    () => null,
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
  options: { played?: number; voice: Voice; game: string },
  handlers: StreamHandlers,
): Promise<string | null> {
  const payload: Record<string, unknown> = {
    ...position(p),
    voice: options.voice,
    game: options.game,
    stream: true,
  };
  if (options.played !== undefined) payload.played = options.played;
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
          else if (ev.type === "delta" && ev.text)
            handlers.onDelta?.(ev.text);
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

/** What a reading draws on the board: a letter on each candidate and the chosen
 * line as numbered stones. The chosen line is never hidden: where it passes
 * through another candidate's point, the number stays and that letter goes. */
export function overlay(read: Read, pick: number, p: Position) {
  const chosen = read.lines[pick] ?? read.lines[0];
  const path = new Map<number, [number, Cell]>();
  chosen?.pv.forEach((m, i) => {
    if (i && m >= 0 && m !== chosen.move && !p.board[m] && !path.has(m))
      path.set(m, [i + 1, i % 2 ? ((3 - p.turn) as Cell) : p.turn]);
  });
  const marks = new Map<number, string>();
  read.lines.forEach((l, i) => {
    if (l.move >= 0 && !path.has(l.move)) marks.set(l.move, "ABC"[i]);
  });
  return { marks, path };
}

export interface VariationStep {
  move: number;
  num: number;
  color: Cell;
}

/** Extract the clean playable sequence of moves in a candidate's PV (capped for legibility). */
export function variationSteps(
  read: Read,
  pick: number,
  p: Position,
  limit = 8,
): VariationStep[] {
  const chosen = read.lines[pick] ?? read.lines[0];
  if (!chosen) return [];
  const raw = chosen.pv.length ? chosen.pv : [chosen.move];
  const steps: VariationStep[] = [];
  let turn: Cell = p.turn;
  for (const m of raw.slice(0, limit)) {
    steps.push({ move: m, num: steps.length + 1, color: turn });
    turn = (3 - turn) as Cell;
  }
  return steps;
}

/** Step-by-step interactive variation overlay for Ask Moku:
 * replays moves `1..step` legally (so captures remove stones cleanly), marks
 * every played variation stone with unmistakable Black/White color + step number
 * (including move 1), highlights move `step` as current, and shows candidate
 * letters for unplayed options. */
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
  let cur = p;
  const line = new Map<number, LineStone>();
  for (let i = 0; i < clamped; i++) {
    const s = steps[i];
    const next = play(cur, s.move);
    if (next) cur = next;
    if (s.move >= 0) {
      line.set(s.move, {
        num: s.num,
        color: s.color,
        current: i === clamped - 1,
      });
    }
  }
  // Remove any earlier variation stone that was subsequently captured during playback.
  for (const idx of [...line.keys()]) {
    if (cur.board[idx] === 0) line.delete(idx);
  }
  const marks = new Map<number, string>();
  read.lines.forEach((l, i) => {
    if (l.move >= 0 && !line.has(l.move) && !cur.board[l.move]) {
      marks.set(l.move, "ABC"[i]);
    }
  });
  return { boardPos: cur, marks, line, steps };
}

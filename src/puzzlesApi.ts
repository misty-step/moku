// Deterministic, spoiler-free HTTP API for Moku's Learn exercises and
// KataGo-verified puzzle bank. No engine calls or external services needed.
import beginnerFile from "../data/puzzles/beginner.json" with { type: "json" };
import verifiedFile from "../data/puzzles/moku_verified_puzzles.json" with { type: "json" };
import {
  arrange,
  parse,
  region,
  themeName,
  themeOrder,
  tierName,
  tierOrder,
  words,
} from "./bank";
import { point, pointIndex } from "./geometry";
import { komi as defaultKomi, play, refusal } from "./go";
import { color, exercises, type Puzzle } from "./study";
import { koPoint } from "./tactics";
import type { Position, Size } from "./types";

const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "cache-control": "no-store" },
  });

const problem = (error: string, status = 400) => json({ error }, status);

/** Parse a move supplied as a board index (-1..size*size-1) or Go vertex ("E5", "pass"). */
export function parseMove(input: unknown, size: Size): number | null {
  if (typeof input === "number") {
    return Number.isInteger(input) && input >= -1 && input < size * size
      ? input
      : null;
  }
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) return null;
    if (trimmed.toLowerCase() === "pass") return -1;
    return pointIndex(trimmed, size);
  }
  return null;
}

/** Deterministic legal moves and ko ban for any position. */
export function legalState(pos: Position) {
  const legalMoves: number[] = [];
  const legalVertices: string[] = [];
  if (pos.passes < 2) {
    for (let i = 0; i < pos.board.length; i++) {
      if (play(pos, i)) {
        legalMoves.push(i);
        legalVertices.push(point(i, pos.size));
      }
    }
    legalMoves.push(-1);
    legalVertices.push("pass");
  }
  const ko = koPoint(pos) ?? null;
  return {
    legalMoves,
    legalVertices,
    koPoint: ko,
    koVertex: ko === null ? null : point(ko, pos.size),
  };
}

let cachedCatalog: Puzzle[] | undefined;
let cachedById: Map<string, Puzzle> | undefined;

function catalog() {
  if (!cachedCatalog) {
    const bank = arrange([...parse(beginnerFile), ...parse(verifiedFile)]);
    cachedCatalog = [...exercises, ...bank];
    cachedById = new Map(cachedCatalog.map((p) => [p.id, p]));
  }
  return { all: cachedCatalog, byId: cachedById! };
}

function tierOf(p: Puzzle) {
  return p.verified?.tier ?? "learn";
}

function tierLabelOf(tier: string) {
  return tier === "learn" ? "Learn" : tierName(tier);
}

function themeOf(p: Puzzle) {
  return p.verified?.theme ?? "learn";
}

function themeLabelOf(theme: string) {
  return theme === "learn" ? "Learn" : themeName(theme);
}

/** Spoiler-free puzzle summary (never includes targets or refutations). */
function summaryOf(p: Puzzle) {
  const tier = tierOf(p);
  const theme = themeOf(p);
  return {
    id: p.id,
    number: p.number ?? null,
    name: p.name ?? null,
    task: p.task ?? null,
    size: p.start.size,
    toPlay: color(p.start.turn),
    turn: p.start.turn,
    komi: p.start.komi ?? defaultKomi,
    tier,
    tierLabel: tierLabelOf(tier),
    theme,
    themeLabel: themeLabelOf(theme),
  };
}

function stonesOf(pos: Position): ["B" | "W", string][] {
  const stones: ["B" | "W", string][] = [];
  for (let i = 0; i < pos.board.length; i++) {
    const cell = pos.board[i];
    if (cell === 1) stones.push(["B", point(i, pos.size)]);
    else if (cell === 2) stones.push(["W", point(i, pos.size)]);
  }
  return stones;
}

export async function handlePuzzles(
  request: Request,
  readRecord: (
    request: Request,
    cap: number,
  ) => Promise<Record<string, unknown> | null>,
): Promise<Response> {
  const url = new URL(request.url);
  const suffix = url.pathname.slice("/api/puzzles".length).replace(/\/$/, "");
  const { all, byId } = catalog();

  if (!suffix) {
    if (request.method !== "GET" && request.method !== "HEAD")
      return problem("Method not allowed.", 405);
    const params = url.searchParams;
    const tierParam = params.get("tier")?.trim() || null;
    const themeParam = params.get("theme")?.trim() || null;
    const sizeRaw = params.get("size");
    const sizeParam = sizeRaw !== null ? Number(sizeRaw) : null;
    if (sizeParam !== null && ![9, 13, 19].includes(sizeParam))
      return problem("Board size must be 9, 13, or 19.");
    const limitRaw = params.get("limit");
    const limit = limitRaw === null ? 24 : Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      return problem("Limit must be an integer between 1 and 100.");
    const offsetRaw = params.get("offset");
    const offset = offsetRaw === null ? 0 : Number(offsetRaw);
    if (!Number.isInteger(offset) || offset < 0)
      return problem("Offset must be a non-negative integer.");

    const filtered = all.filter(
      (p) =>
        (!tierParam || tierOf(p) === tierParam) &&
        (!themeParam || themeOf(p) === themeParam) &&
        (!sizeParam || p.start.size === sizeParam),
    );
    const page = filtered.slice(offset, offset + limit).map(summaryOf);
    const tierCounts = new Map<string, number>();
    const themeCounts = new Map<string, number>();
    for (const p of all) {
      const t = tierOf(p);
      tierCounts.set(t, (tierCounts.get(t) ?? 0) + 1);
      const th = themeOf(p);
      themeCounts.set(th, (themeCounts.get(th) ?? 0) + 1);
    }
    const tiers = [...tierCounts.entries()]
      .sort(
        ([a], [b]) =>
          (a === "learn" ? -100 : tierOrder(a)) -
          (b === "learn" ? -100 : tierOrder(b)),
      )
      .map(([id, count]) => ({ id, label: tierLabelOf(id), count }));
    const themes = [...themeCounts.entries()]
      .sort(
        ([a], [b]) =>
          (a === "learn" ? -1 : themeOrder(a)) -
          (b === "learn" ? -1 : themeOrder(b)),
      )
      .map(([id, count]) => ({ id, label: themeLabelOf(id), count }));

    const res = json({
      total: filtered.length,
      limit,
      offset,
      nextOffset:
        offset + page.length < filtered.length ? offset + page.length : null,
      tiers,
      themes,
      puzzles: page,
    });
    return request.method === "HEAD"
      ? new Response(null, { status: res.status, headers: res.headers })
      : res;
  }

  const match = suffix.match(/^\/([A-Za-z0-9_-]{1,64})(?:\/(hint|attempt))?$/);
  if (!match) return problem("Puzzle not found.", 404);
  const puzzle = byId.get(match[1]);
  if (!puzzle) return problem("Puzzle not found.", 404);
  const sub = match[2] ?? "read";

  if (sub === "read") {
    if (request.method !== "GET" && request.method !== "HEAD")
      return problem("Method not allowed.", 405);
    const legal = legalState(puzzle.start);
    const res = json({
      ...summaryOf(puzzle),
      prompt: words(puzzle, "task", puzzle.targets[0]),
      board: puzzle.start.board,
      stones: stonesOf(puzzle.start),
      legalMoves: legal.legalMoves,
      legalVertices: legal.legalVertices,
    });
    return request.method === "HEAD"
      ? new Response(null, { status: res.status, headers: res.headers })
      : res;
  }

  if (sub === "hint") {
    if (request.method !== "GET" && request.method !== "HEAD")
      return problem("Method not allowed.", 405);
    const revealParam = url.searchParams.get("reveal");
    const reveal = revealParam === "true" || revealParam === "1";
    const target = puzzle.targets[0];
    const theme = themeOf(puzzle);
    const res = json({
      id: puzzle.id,
      hint: words(puzzle, "hint", target),
      region: region(target, puzzle.start.size),
      theme,
      themeLabel: themeLabelOf(theme),
      answer: reveal ? point(target, puzzle.start.size) : null,
      answerIndex: reveal ? target : null,
      answerMessage: reveal ? words(puzzle, "point", target) : null,
    });
    return request.method === "HEAD"
      ? new Response(null, { status: res.status, headers: res.headers })
      : res;
  }

  // POST /api/puzzles/{id}/attempt
  if (request.method !== "POST") return problem("Method not allowed.", 405);
  const data = await readRecord(request, 1024);
  if (!data) return problem("Send JSON with a move index or Go vertex.");
  const move = parseMove(data.move, puzzle.start.size);
  if (move === null)
    return problem(
      'Choose a valid intersection (e.g. "E5", "pass", or board index).',
    );

  const vertexName = move === -1 ? "pass" : point(move, puzzle.start.size);
  const bad = refusal(puzzle.start, move);
  if (bad) {
    return json({
      id: puzzle.id,
      move,
      vertex: vertexName,
      outcome: "illegal",
      solved: false,
      refusal: bad,
      message:
        bad === "occupied"
          ? `${vertexName} is already occupied.`
          : words(puzzle, "illegal", move),
    });
  }

  if (puzzle.targets.includes(move)) {
    const solutionLine = puzzle.verified
      ? puzzle.verified.line.map((i) =>
          i === -1 ? "pass" : point(i, puzzle.start.size),
        )
      : [vertexName];
    return json({
      id: puzzle.id,
      move,
      vertex: vertexName,
      outcome: "solved",
      solved: true,
      message: words(puzzle, "solved", move),
      solutionLine,
    });
  }

  const trap = puzzle.verified?.traps.find((t) => t.line[0] === move);
  if (trap) {
    return json({
      id: puzzle.id,
      move,
      vertex: vertexName,
      outcome: "trap",
      solved: false,
      message: words(puzzle, "trap", move),
      refutation: trap.line.map((i) =>
        i === -1 ? "pass" : point(i, puzzle.start.size),
      ),
    });
  }

  return json({
    id: puzzle.id,
    move,
    vertex: vertexName,
    outcome: "wrong",
    solved: false,
    message: words(puzzle, "wrong", move),
  });
}

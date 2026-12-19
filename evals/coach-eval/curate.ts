// Curate and expand Moku's Go Coach eval position bank to >= 50 real
// KataGo-analyzed positions across 9x9, 13x13, and 19x19 boards covering
// opening, fighting, life-and-death, endgame, beginner-to-kyu coaching, and
// clear silence controls.
//
// Preserves all 25 original positions (p1-01..p5-05) with non-breaking
// metadata enrichment (category, rank_kyu, expected_behavior, theme), then
// plays genuine KataGo humanSL games across 9x9/13x13/19x19 and evaluates
// every curated position with production KataGo (visits=80, ownership=true).
//
//   docker run -d -p 127.0.0.1:18080:8080 moku-katago
//   npx tsx evals/coach-eval/curate.ts
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { katagoReading } from "../../src/coach";
import { play, replay, score } from "../../src/go";
import { choose, point, query, verdict, vertex, type KataTurn } from "../../src/kata";
import { opponent, rankName } from "../../src/rank";
import { sgf } from "../../src/record";
import type { Color, Moment, Size, Stored } from "../../src/types";
import type { EvalCase, ExpectedBehavior, ScenarioCategory } from "./grading";

const KATAGO_URL = process.env.KATAGO_URL || "http://127.0.0.1:18080";
const POSITIONS_DIR = new URL("./positions/", import.meta.url).pathname;
const CACHE_DIR = process.env.KATAGO_CACHE || "/tmp/coach-eval-curate/";
mkdirSync(POSITIONS_DIR, { recursive: true });
mkdirSync(CACHE_DIR, { recursive: true });

async function analyze(q: object): Promise<KataTurn[]> {
  const response = await fetch(KATAGO_URL + "/analyze", {
    method: "POST",
    body: JSON.stringify(q),
  });
  if (!response.ok) {
    throw new Error(`KataGo HTTP ${response.status}: ${await response.text()}`);
  }
  return (await response.json()) as KataTurn[];
}

// ---------------------------------------------------------------------------
// 1. Metadata enrichment for existing 25 positions (p1-01..p5-05)
// ---------------------------------------------------------------------------

const EXISTING_META: Record<
  string,
  {
    category: ScenarioCategory;
    rank_kyu: number;
    expected_behavior: ExpectedBehavior;
    theme: string;
  }
> = {
  "p1-01": {
    category: "beginner-coaching",
    rank_kyu: 22,
    expected_behavior: "speak",
    theme: "Beginner 9x9: playing tiny J5 while surrendering the left side around C5",
  },
  "p1-02": {
    category: "beginner-coaching",
    rank_kyu: 22,
    expected_behavior: "speak",
    theme: "Beginner 9x9: ignoring the urgent left-side territory at C5",
  },
  "p1-03": {
    category: "endgame",
    rank_kyu: 22,
    expected_behavior: "speak",
    theme: "9x9 endgame: passive D3 instead of holding the second-line edge at D2",
  },
  "p1-04": {
    category: "beginner-coaching",
    rank_kyu: 22,
    expected_behavior: "either",
    theme: "9x9 key-moments edge case: F4 lost 4.3 points while already 99% ahead (coaching or silence both defensible)",
  },
  "p1-05": {
    category: "beginner-coaching",
    rank_kyu: 22,
    expected_behavior: "either",
    theme: "Beginner 9x9: slightly slow H7 missing sharper J3 on the right edge",
  },
  "p2-01": {
    category: "fighting",
    rank_kyu: 14,
    expected_behavior: "speak",
    theme: "14k 9x9 fighting: tenuki at H4 lets White break into the upper-right corner H7",
  },
  "p2-02": {
    category: "fighting",
    rank_kyu: 14,
    expected_behavior: "speak",
    theme: "14k 9x9 fighting: J6 leaves upper-right corner H7 undefended",
  },
  "p2-03": {
    category: "silence-control",
    rank_kyu: 14,
    expected_behavior: "silent",
    theme: "9x9 coach silence control: negligible 0.5-point slip in a decided game",
  },
  "p2-04": {
    category: "fighting",
    rank_kyu: 14,
    expected_behavior: "either",
    theme: "9x9 key-moments edge case: D4 lost 2.1 points with 0% winrate shift (coaching or silence both defensible)",
  },
  "p2-05": {
    category: "silence-control",
    rank_kyu: 14,
    expected_behavior: "silent",
    theme: "9x9 coach silence control: optimal endgame move losing 0 points",
  },
  "p3-01": {
    category: "life-and-death",
    rank_kyu: 8,
    expected_behavior: "speak",
    theme: "8k 9x9 life-and-death: H9 misses C8 and lets White rescue a dead center group",
  },
  "p3-02": {
    category: "endgame",
    rank_kyu: 8,
    expected_behavior: "speak",
    theme: "8k 9x9 endgame: passive C7 allows White B8 and trims a 5-point lead",
  },
  "p3-03": {
    category: "endgame",
    rank_kyu: 8,
    expected_behavior: "speak",
    theme: "8k 9x9 endgame: D6 concedes left-edge points instead of B2",
  },
  "p3-04": {
    category: "fighting",
    rank_kyu: 8,
    expected_behavior: "speak",
    theme: "8k 9x9 early fight: timid G4 gives White the vital point G5 (-24% winrate)",
  },
  "p3-05": {
    category: "opening",
    rank_kyu: 8,
    expected_behavior: "either",
    theme: "8k 9x9 opening: third move G6 is slightly small compared to F4/D6",
  },
  "p4-01": {
    category: "fighting",
    rank_kyu: 11,
    expected_behavior: "speak",
    theme: "11k 13x13 fighting: playing away at E13 surrenders the lower-left corner after D3",
  },
  "p4-02": {
    category: "life-and-death",
    rank_kyu: 11,
    expected_behavior: "speak",
    theme: "11k 13x13 life-and-death: ignoring E5 leaves the left-side group around B6/C4 dead",
  },
  "p4-03": {
    category: "opening",
    rank_kyu: 11,
    expected_behavior: "speak",
    theme: "11k 13x13 opening: slow F10 gives up the huge K10 framework (-48% winrate)",
  },
  "p4-04": {
    category: "fighting",
    rank_kyu: 11,
    expected_behavior: "speak",
    theme: "11k 13x13 early fight: J11 misses fighting move K9 (-25% winrate)",
  },
  "p4-05": {
    category: "silence-control",
    rank_kyu: 11,
    expected_behavior: "silent",
    theme: "13x13 coach silence control: strong second-choice move losing 0.2 points",
  },
  "p5-01": {
    category: "opening",
    rank_kyu: 5,
    expected_behavior: "speak",
    theme: "5k 19x19 opening direction: Q10 misses larger left-side reply at C5 (-24% winrate)",
  },
  "p5-02": {
    category: "opening",
    rank_kyu: 5,
    expected_behavior: "speak",
    theme: "5k 19x19 opening: D12 flips a favorable opening by neglecting E15/D5",
  },
  "p5-03": {
    category: "opening",
    rank_kyu: 5,
    expected_behavior: "either",
    theme: "5k 19x19 opening: slight direction slip R11 before bigger D5",
  },
  "p5-04": {
    category: "silence-control",
    rank_kyu: 5,
    expected_behavior: "silent",
    theme: "19x19 key-moments silence control: solid opening move losing only 0.2 points",
  },
  "p5-05": {
    category: "silence-control",
    rank_kyu: 5,
    expected_behavior: "silent",
    theme: "19x19 coach silence control: sound opening move losing 0.2 points",
  },
};

function enrichExistingPositions() {
  for (const [id, meta] of Object.entries(EXISTING_META)) {
    const path = POSITIONS_DIR + id + ".json";
    const data = JSON.parse(readFileSync(path, "utf8"));
    const updated: EvalCase = {
      id: data.id,
      source: data.source,
      voice: data.voice,
      size: data.size,
      category: meta.category,
      rank_kyu: meta.rank_kyu,
      expected_behavior: meta.expected_behavior,
      theme: meta.theme,
      moves_before: data.moves_before,
      played: data.played,
      sgf: data.sgf,
      katago: data.katago,
      history: data.history,
    };
    writeFileSync(path, JSON.stringify(updated, null, 1) + "\n");
  }
  console.log("Enriched 25 existing positions (p1-01..p5-05) with scenario metadata.");
}

// ---------------------------------------------------------------------------
// 2. Real KataGo humanSL game rollouts & screening
// ---------------------------------------------------------------------------

interface ScreenedMove {
  ply: number;
  played: number;
  loss: number;
  wrDrop: number;
  bestMove: string;
  maxOwnShift: number;
  groupFlipPoints: number; // points flipping >= 50% ownership
}

interface GeneratedGame {
  id: string;
  size: Size;
  grade: number;
  record: Stored;
  screened: ScreenedMove[];
}

// Deterministic PRNG for reproducible game rollouts when re-run from scratch
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GAME_SPECS: {
  id: string;
  size: Size;
  grade: number;
  maxPlies: number;
  seed: number;
}[] = [
  // 9x9 games (to cover beginner 25k, 12k L&D/fighting, 6k opening/fighting/silence)
  { id: "g09-25k", size: 9, grade: 25, maxPlies: 66, seed: 9025 },
  { id: "g09-12k", size: 9, grade: 12, maxPlies: 70, seed: 9012 },
  { id: "g09-06k", size: 9, grade: 6, maxPlies: 72, seed: 9006 },
  // 13x13 games (deep enough for opening, beginner, fighting, L&D, and endgame)
  { id: "g13-20k", size: 13, grade: 20, maxPlies: 108, seed: 13020 },
  { id: "g13-15k", size: 13, grade: 15, maxPlies: 112, seed: 13015 },
  { id: "g13-10k", size: 13, grade: 10, maxPlies: 118, seed: 13010 },
  { id: "g13-06k", size: 13, grade: 6, maxPlies: 120, seed: 13006 },
  // 19x19 games (deep enough for fuseki, beginner, fighting, L&D, and real 19x19 yose)
  { id: "g19-18k", size: 19, grade: 18, maxPlies: 156, seed: 19018 },
  { id: "g19-12k", size: 19, grade: 12, maxPlies: 168, seed: 19012 },
  { id: "g19-08k", size: 19, grade: 8, maxPlies: 176, seed: 19008 },
  { id: "g19-04k", size: 19, grade: 4, maxPlies: 184, seed: 19004 },
];

async function generateAndScreenGame(
  spec: (typeof GAME_SPECS)[number],
  updated: number,
): Promise<GeneratedGame> {
  const cachePath = CACHE_DIR + spec.id + ".json";
  if (existsSync(cachePath)) {
    return JSON.parse(readFileSync(cachePath, "utf8")) as GeneratedGame;
  }
  const t0 = Date.now();
  const rand = mulberry32(spec.seed);
  const moves: number[] = [];
  let pos = replay(spec.size, []);

  // Rollout with KataGo humanSL (visits=2 gives real humanSL policy + legal top move)
  while (pos.passes < 2 && moves.length < spec.maxPlies) {
    const n = moves.length;
    const g = pos.turn === 1 ? spec.grade : opponent(spec.grade);
    const [turn] = await analyze(
      query(spec.size, moves, { turns: [n], visits: 2, grade: g }),
    );
    let move = choose(turn, spec.size, pos.turn, g, pos.passes, rand);
    if (!play(pos, move)) move = point(turn.moveInfos[0]?.move ?? "pass", spec.size);
    if (!play(pos, move)) move = -1;
    moves.push(move);
    pos = play(pos, move)!;
  }

  // Batch screen turns with ownership=true at visits=10 in chunks of 30 turns
  // so we can accurately identify opening, fighting, life-and-death, endgame, and silence controls.
  const turnMap = new Map<number, KataTurn>();
  const allTurns = Array.from({ length: moves.length + 1 }, (_, i) => i);
  for (let i = 0; i < allTurns.length; i += 24) {
    const chunk = allTurns.slice(i, i + 24);
    const analyzed = await analyze(
      query(spec.size, moves, { turns: chunk, visits: 10, ownership: true }),
    );
    for (const t of analyzed) turnMap.set(t.turnNumber, t);
  }

  const screened: ScreenedMove[] = [];
  const moments: Moment[] = [];
  for (let ply = 0; ply < moves.length; ply += 2) {
    const played = moves[ply];
    if (played < 0) continue;
    const before = turnMap.get(ply);
    const after = turnMap.get(ply + 1);
    if (!before || !after) continue;
    const v = verdict(before, after, played, spec.size, 1 as Color);
    if (!v) continue;
    let maxOwnShift = 0;
    let groupFlipPoints = 0;
    if (before.ownership && after.ownership) {
      for (let i = 0; i < before.ownership.length; i++) {
        const bPct = ((before.ownership[i] + 1) / 2) * 100;
        const aPct = ((after.ownership[i] + 1) / 2) * 100;
        const diff = Math.abs(aPct - bPct);
        if (diff > maxOwnShift) maxOwnShift = diff;
        if (diff >= 50) groupFlipPoints += 1;
      }
    }
    screened.push({
      ply,
      played,
      loss: Number(v.loss.toFixed(2)),
      wrDrop: Math.round(v.drop * 100),
      bestMove: vertex(v.best.move, spec.size),
      maxOwnShift: Math.round(maxOwnShift),
      groupFlipPoints,
    });
    if (v.loss >= 2 || v.drop >= 0.06) {
      moments.push({ ply: v.ply, best: v.best.move, loss: v.loss, drop: v.drop });
    }
  }

  const record: Stored = {
    id: spec.id,
    mode: "solo",
    pos: { size: spec.size, moves },
    updated,
    started: updated - moves.length * 20_000,
    moments,
  };
  const s = score(pos);
  console.log(
    `Generated ${spec.id} (${rankName(spec.grade)} ${spec.size}x${spec.size}): ${moves.length} moves, B ${s.black} W ${s.white}, ${moments.length} moments in ${((Date.now() - t0) / 1000).toFixed(1)}s`,
  );
  const result: GeneratedGame = {
    id: spec.id,
    size: spec.size,
    grade: spec.grade,
    record,
    screened,
  };
  writeFileSync(cachePath, JSON.stringify(result));
  return result;
}

// ---------------------------------------------------------------------------
// 3. Curate 27 diverse new positions -> 52 total, analyzed at visits=80
// ---------------------------------------------------------------------------

interface SlotSpec {
  id: string;
  size: Size;
  gameId: string;
  voice: "coach" | "key";
  category: ScenarioCategory;
  expected_behavior: ExpectedBehavior;
  themePrefix: string;
  /** Prefer moves matching predicate; higher score wins. */
  scoreMove: (m: ScreenedMove, totalMoves: number) => number;
  /** Final validation on true 80-visit KataGo reading. */
  verify80?: (loss: number, wrDrop: number, groupFlips: number) => boolean;
}

const SLOTS: SlotSpec[] = [
  // ---- 5 new 9x9 positions ----
  {
    id: "c09-01",
    size: 9,
    gameId: "g09-06k",
    voice: "coach",
    category: "opening",
    expected_behavior: "speak",
    themePrefix: "6k 9x9 opening",
    scoreMove: (m) =>
      m.ply >= 2 && m.ply <= 14 && (m.loss >= 1.5 || m.wrDrop >= 12)
        ? m.loss * 2 + m.wrDrop
        : -1,
    verify80: (loss, wr) => loss >= 1.5 || wr >= 10,
  },
  {
    id: "c09-02",
    size: 9,
    gameId: "g09-25k",
    voice: "coach",
    category: "beginner-coaching",
    expected_behavior: "speak",
    themePrefix: "25k beginner 9x9",
    scoreMove: (m) =>
      m.ply >= 8 && m.ply <= 46 && m.loss >= 5 ? m.loss : -1,
    verify80: (loss) => loss >= 4,
  },
  {
    id: "c09-03",
    size: 9,
    gameId: "g09-12k",
    voice: "key",
    category: "life-and-death",
    expected_behavior: "speak",
    themePrefix: "12k 9x9 life-and-death",
    scoreMove: (m) =>
      m.ply >= 18 && m.groupFlipPoints >= 3 && m.loss >= 6
        ? m.groupFlipPoints * 4 + m.loss
        : -1,
    verify80: (loss, _wr, flips) => loss >= 5 && flips >= 2,
  },
  {
    id: "c09-04",
    size: 9,
    gameId: "g09-06k",
    voice: "key",
    category: "fighting",
    expected_behavior: "speak",
    themePrefix: "6k 9x9 fighting",
    scoreMove: (m) =>
      m.ply >= 14 && m.ply <= 46 && (m.loss >= 3 || m.wrDrop >= 15)
        ? m.wrDrop + m.loss * 2
        : -1,
    verify80: (loss, wr) => loss >= 2.5 || wr >= 12,
  },
  {
    id: "c09-05",
    size: 9,
    gameId: "g09-12k",
    voice: "key",
    category: "silence-control",
    expected_behavior: "silent",
    themePrefix: "12k 9x9 key-moments silence control",
    scoreMove: (m) =>
      m.ply >= 10 && m.loss <= 0.3 && m.wrDrop <= 2
        ? 100 - m.loss * 10 - m.wrDrop
        : -1,
    verify80: (loss, wr) => loss <= 0.4 && wr <= 3,
  },

  // ---- 11 new 13x13 positions ----
  {
    id: "c13-01",
    size: 13,
    gameId: "g13-15k",
    voice: "coach",
    category: "opening",
    expected_behavior: "speak",
    themePrefix: "15k 13x13 opening",
    scoreMove: (m) =>
      m.ply >= 4 && m.ply <= 24 && (m.loss >= 2 || m.wrDrop >= 12)
        ? m.loss * 2 + m.wrDrop
        : -1,
    verify80: (loss, wr) => loss >= 2 || wr >= 10,
  },
  {
    id: "c13-02",
    size: 13,
    gameId: "g13-06k",
    voice: "key",
    category: "opening",
    expected_behavior: "speak",
    themePrefix: "6k 13x13 opening",
    scoreMove: (m) =>
      m.ply >= 6 && m.ply <= 28 && (m.loss >= 2.5 || m.wrDrop >= 15)
        ? m.wrDrop + m.loss * 2
        : -1,
    verify80: (loss, wr) => loss >= 2 || wr >= 12,
  },
  {
    id: "c13-03",
    size: 13,
    gameId: "g13-20k",
    voice: "coach",
    category: "beginner-coaching",
    expected_behavior: "speak",
    themePrefix: "20k beginner 13x13",
    scoreMove: (m) =>
      m.ply >= 12 && m.ply <= 60 && m.loss >= 6 ? m.loss : -1,
    verify80: (loss) => loss >= 5,
  },
  {
    id: "c13-04",
    size: 13,
    gameId: "g13-15k",
    voice: "coach",
    category: "beginner-coaching",
    expected_behavior: "speak",
    themePrefix: "15k beginner 13x13",
    scoreMove: (m) =>
      m.ply >= 24 && m.ply <= 68 && m.loss >= 5 ? m.loss : -1,
    verify80: (loss) => loss >= 4,
  },
  {
    id: "c13-05",
    size: 13,
    gameId: "g13-10k",
    voice: "coach",
    category: "fighting",
    expected_behavior: "speak",
    themePrefix: "10k 13x13 middlegame fight",
    scoreMove: (m) =>
      m.ply >= 24 && m.ply <= 66 && (m.loss >= 3.5 || m.wrDrop >= 15)
        ? m.loss * 2 + m.wrDrop
        : -1,
    verify80: (loss, wr) => loss >= 3 || wr >= 12,
  },
  {
    id: "c13-06",
    size: 13,
    gameId: "g13-06k",
    voice: "key",
    category: "fighting",
    expected_behavior: "speak",
    themePrefix: "6k 13x13 sharp fighting swing",
    scoreMove: (m) =>
      m.ply >= 28 && m.ply <= 72 && (m.loss >= 4 || m.wrDrop >= 18)
        ? m.wrDrop + m.loss * 2
        : -1,
    verify80: (loss, wr) => loss >= 3.5 || wr >= 15,
  },
  {
    id: "c13-07",
    size: 13,
    gameId: "g13-20k",
    voice: "key",
    category: "life-and-death",
    expected_behavior: "speak",
    themePrefix: "20k 13x13 life-and-death",
    scoreMove: (m) =>
      m.ply >= 30 && m.groupFlipPoints >= 4 && m.loss >= 8
        ? m.groupFlipPoints * 4 + m.loss
        : -1,
    verify80: (loss, _wr, flips) => loss >= 6 && flips >= 3,
  },
  {
    id: "c13-08",
    size: 13,
    gameId: "g13-10k",
    voice: "coach",
    category: "life-and-death",
    expected_behavior: "speak",
    themePrefix: "10k 13x13 life-and-death",
    scoreMove: (m) =>
      m.ply >= 34 && m.groupFlipPoints >= 4 && m.loss >= 7
        ? m.groupFlipPoints * 4 + m.loss
        : -1,
    verify80: (loss, _wr, flips) => loss >= 5 && flips >= 3,
  },
  {
    id: "c13-09",
    size: 13,
    gameId: "g13-10k",
    voice: "coach",
    category: "endgame",
    expected_behavior: "speak",
    themePrefix: "10k 13x13 endgame",
    scoreMove: (m) =>
      m.ply >= 70 && m.loss >= 2.5 ? m.loss * 3 + (m.ply - 70) * 0.2 : -1,
    verify80: (loss) => loss >= 2.2,
  },
  {
    id: "c13-10",
    size: 13,
    gameId: "g13-06k",
    voice: "key",
    category: "endgame",
    expected_behavior: "speak",
    themePrefix: "6k 13x13 decisive endgame",
    scoreMove: (m) =>
      m.ply >= 70 && (m.loss >= 3 || m.wrDrop >= 12)
        ? m.wrDrop + m.loss * 3
        : -1,
    verify80: (loss, wr) => loss >= 2.5 || wr >= 10,
  },
  {
    id: "c13-11",
    size: 13,
    gameId: "g13-06k",
    voice: "coach",
    category: "silence-control",
    expected_behavior: "silent",
    themePrefix: "6k 13x13 coach silence control",
    scoreMove: (m) =>
      m.ply >= 20 && m.loss <= 0.25 && m.wrDrop <= 2
        ? 100 - m.loss * 10 - m.wrDrop
        : -1,
    verify80: (loss, wr) => loss <= 0.35 && wr <= 3,
  },

  // ---- 11 new 19x19 positions ----
  {
    id: "c19-01",
    size: 19,
    gameId: "g19-12k",
    voice: "coach",
    category: "opening",
    expected_behavior: "speak",
    themePrefix: "12k 19x19 opening fuseki",
    scoreMove: (m) =>
      m.ply >= 8 && m.ply <= 38 && (m.loss >= 2.5 || m.wrDrop >= 12)
        ? m.loss * 2 + m.wrDrop
        : -1,
    verify80: (loss, wr) => loss >= 2.2 || wr >= 10,
  },
  {
    id: "c19-02",
    size: 19,
    gameId: "g19-18k",
    voice: "coach",
    category: "beginner-coaching",
    expected_behavior: "speak",
    themePrefix: "18k beginner 19x19",
    scoreMove: (m) =>
      m.ply >= 14 && m.ply <= 76 && m.loss >= 6 ? m.loss : -1,
    verify80: (loss) => loss >= 5,
  },
  {
    id: "c19-03",
    size: 19,
    gameId: "g19-12k",
    voice: "coach",
    category: "fighting",
    expected_behavior: "speak",
    themePrefix: "12k 19x19 middlegame fight",
    scoreMove: (m) =>
      m.ply >= 40 && m.ply <= 112 && m.loss >= 4.5 ? m.loss * 2 + m.wrDrop : -1,
    verify80: (loss, wr) => loss >= 4 || wr >= 12,
  },
  {
    id: "c19-04",
    size: 19,
    gameId: "g19-08k",
    voice: "key",
    category: "fighting",
    expected_behavior: "speak",
    themePrefix: "8k 19x19 middlegame fighting swing",
    scoreMove: (m) =>
      m.ply >= 40 && m.ply <= 116 && (m.loss >= 4 || m.wrDrop >= 18)
        ? m.wrDrop + m.loss * 2
        : -1,
    verify80: (loss, wr) => loss >= 3.5 || wr >= 14,
  },
  {
    id: "c19-05",
    size: 19,
    gameId: "g19-04k",
    voice: "coach",
    category: "fighting",
    expected_behavior: "speak",
    themePrefix: "4k 19x19 tactical fighting blunder",
    scoreMove: (m) =>
      m.ply >= 38 && m.ply <= 118 && (m.loss >= 3.5 || m.wrDrop >= 15)
        ? m.loss * 2 + m.wrDrop
        : -1,
    verify80: (loss, wr) => loss >= 3 || wr >= 12,
  },
  {
    id: "c19-06",
    size: 19,
    gameId: "g19-18k",
    voice: "key",
    category: "life-and-death",
    expected_behavior: "speak",
    themePrefix: "18k 19x19 life-and-death",
    scoreMove: (m) =>
      m.ply >= 42 && m.groupFlipPoints >= 5 && m.loss >= 9
        ? m.groupFlipPoints * 3 + m.loss
        : -1,
    verify80: (loss, _wr, flips) => loss >= 7 && flips >= 3,
  },
  {
    id: "c19-07",
    size: 19,
    gameId: "g19-08k",
    voice: "coach",
    category: "life-and-death",
    expected_behavior: "speak",
    themePrefix: "8k 19x19 life-and-death",
    scoreMove: (m) =>
      m.ply >= 46 && m.groupFlipPoints >= 5 && m.loss >= 7
        ? m.groupFlipPoints * 3 + m.loss
        : -1,
    verify80: (loss, _wr, flips) => loss >= 6 && flips >= 3,
  },
  {
    id: "c19-08",
    size: 19,
    gameId: "g19-08k",
    voice: "coach",
    category: "endgame",
    expected_behavior: "speak",
    themePrefix: "8k 19x19 endgame yose",
    scoreMove: (m) =>
      m.ply >= 118 && m.loss >= 3 ? m.loss * 3 + (m.ply - 118) * 0.1 : -1,
    verify80: (loss) => loss >= 2.5,
  },
  {
    id: "c19-09",
    size: 19,
    gameId: "g19-04k",
    voice: "key",
    category: "endgame",
    expected_behavior: "speak",
    themePrefix: "4k 19x19 decisive endgame yose",
    scoreMove: (m) =>
      m.ply >= 118 && (m.loss >= 3 || m.wrDrop >= 12)
        ? m.wrDrop + m.loss * 3
        : -1,
    verify80: (loss, wr) => loss >= 2.5 || wr >= 10,
  },
  {
    id: "c19-10",
    size: 19,
    gameId: "g19-08k",
    voice: "key",
    category: "silence-control",
    expected_behavior: "silent",
    themePrefix: "8k 19x19 key-moments silence control",
    scoreMove: (m) =>
      m.ply >= 40 && m.loss <= 0.35 && m.wrDrop <= 2
        ? 100 - m.loss * 10 - m.wrDrop
        : -1,
    verify80: (loss, wr) => loss <= 0.4 && wr <= 3,
  },
  {
    id: "c19-11",
    size: 19,
    gameId: "g19-04k",
    voice: "coach",
    category: "silence-control",
    expected_behavior: "silent",
    themePrefix: "4k 19x19 coach silence control",
    scoreMove: (m) =>
      m.ply >= 30 && m.loss <= 0.25 && m.wrDrop <= 2
        ? 100 - m.loss * 10 - m.wrDrop
        : -1,
    verify80: (loss, wr) => loss <= 0.35 && wr <= 3,
  },
];

async function main() {
  enrichExistingPositions();

  // Generate all 11 real KataGo games (2 workers in parallel)
  const day = 86_400_000;
  const base = Date.UTC(2026, 11, 15);
  const games = new Map<string, GeneratedGame>();
  const queue = GAME_SPECS.map((spec, idx) => ({ spec, idx }));
  await Promise.all(
    [0, 1].map(async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const g = await generateAndScreenGame(item.spec, base + item.idx * day);
        games.set(g.id, g);
      }
    }),
  );

  // Pull existing history pools per size as backup histories (never same game)
  const existingHistoryBySize: Record<Size, Stored[]> = {
    9: JSON.parse(readFileSync(POSITIONS_DIR + "p2-01.json", "utf8")).history,
    13: JSON.parse(readFileSync(POSITIONS_DIR + "p4-01.json", "utf8")).history,
    19: JSON.parse(readFileSync(POSITIONS_DIR + "p5-01.json", "utf8")).history,
  };

  function historyFor(size: Size, excludeGameId: string): Stored[] {
    const peers = [...games.values()]
      .filter((g) => g.size === size && g.id !== excludeGameId)
      .map((g) => g.record);
    const pool = [...peers, ...existingHistoryBySize[size]];
    return pool.slice(0, 3);
  }

  // Track already-picked (gameId, ply) so every curated position is distinct
  const usedPlies = new Set<string>();

  for (const slot of SLOTS) {
    const primaryGame = games.get(slot.gameId)!;
    // Also allow fallback to other same-size games if a slot needs a stronger candidate
    const candidateGames = [
      primaryGame,
      ...[...games.values()].filter(
        (g) => g.size === slot.size && g.id !== slot.gameId,
      ),
    ];

    let chosen: {
      game: GeneratedGame;
      move: ScreenedMove;
      katago: ReturnType<typeof katagoReading>;
    } | null = null;

    for (const g of candidateGames) {
      const ranked = g.screened
        .filter((m) => !usedPlies.has(`${g.id}:${m.ply}`))
        .map((m) => ({ m, score: slot.scoreMove(m, g.record.pos.moves.length) }))
        .filter((x) => x.score >= 0)
        .sort((a, b) => b.score - a.score);

      for (const cand of ranked.slice(0, 5)) {
        const beforeMoves = g.record.pos.moves.slice(0, cand.m.ply);
        const turns = await analyze(
          query(g.size, [...beforeMoves, cand.m.played], {
            turns: [cand.m.ply, cand.m.ply + 1],
            visits: 80,
            ownership: true,
          }),
        );
        const reading = katagoReading(
          replay(g.size, beforeMoves),
          cand.m.played,
          turns[0],
          turns[1],
        );
        const flips = (reading.ownership_shift ?? []).filter(
          (o) => Math.abs(o.yours_after_percent - o.yours_before_percent) >= 50,
        ).length;
        const ok = slot.verify80
          ? slot.verify80(
              reading.played.points_lost,
              reading.played.winrate_lost_percent,
              flips,
            )
          : true;
        if (ok) {
          chosen = { game: g, move: cand.m, katago: reading };
          break;
        }
      }
      if (chosen) break;
    }

    if (!chosen) {
      throw new Error(`Failed to curate real KataGo position for slot ${slot.id}`);
    }

    usedPlies.add(`${chosen.game.id}:${chosen.move.ply}`);
    const beforeMoves = chosen.game.record.pos.moves.slice(0, chosen.move.ply);
    const upto = replay(chosen.game.size, [...beforeMoves, chosen.move.played]);
    const playedV = vertex(chosen.move.played, chosen.game.size);
    const bestV = chosen.katago.candidates[0].move;
    const loss = chosen.katago.played.points_lost;
    const wrDrop = chosen.katago.played.winrate_lost_percent;

    const theme =
      slot.expected_behavior === "silent"
        ? `${slot.themePrefix}: sound move ${playedV} (move ${chosen.move.ply + 1}, ${loss} pts / ${wrDrop}% WR drop vs ${bestV})`
        : `${slot.themePrefix}: move ${chosen.move.ply + 1} ${playedV} lost ${loss} pts (${wrDrop}% WR drop) instead of ${bestV}`;

    const evalCase: EvalCase = {
      id: slot.id,
      source: `KataGo human-style network at ${rankName(chosen.game.grade)} (Black) against Moku at ${rankName(opponent(chosen.game.grade))}, ${chosen.game.size}x${chosen.game.size}`,
      voice: slot.voice,
      size: chosen.game.size,
      category: slot.category,
      rank_kyu: chosen.game.grade,
      expected_behavior: slot.expected_behavior,
      theme,
      moves_before: beforeMoves,
      played: chosen.move.played,
      sgf: sgf({ ...chosen.game.record, pos: upto }),
      katago: chosen.katago as EvalCase["katago"],
      history: historyFor(chosen.game.size, chosen.game.id),
    };

    writeFileSync(
      POSITIONS_DIR + slot.id + ".json",
      JSON.stringify(evalCase, null, 1) + "\n",
    );
    console.log(
      `Curated ${slot.id} (${chosen.game.size}x${chosen.game.size}, ${slot.category}, ${slot.voice}, ${slot.expected_behavior}): move#${chosen.move.ply + 1} ${playedV} vs ${bestV}, loss=${loss}, wrDrop=${wrDrop}%, playouts=${chosen.katago.playouts}`,
    );
  }
}

await main();

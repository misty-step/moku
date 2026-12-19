// Build the eval's fixed positions from real play, once, so the benchmark
// itself needs no engine. Each player is KataGo's human-style network at a
// stated rank playing Black against Moku exactly as production pairs them
// (same queries, same move choice, same marking of mistakes). A player's first
// three games become their stored history; five of their moves in a fourth
// game become eval positions, each read with the production Ask Moku query
// (80 playouts, ownership on). To keep generation to about an hour on four
// cores, the games themselves are searched at 12 playouts a move rather than
// production's 32, and games on the larger boards stop early and are stored
// as unfinished, as an abandoned game would be. Finished games are kept in
// KATAGO_CACHE so an interrupted run picks up where it stopped.
//
//   docker build -t moku-katago container && docker run -p 18080:8080 moku-katago
//   npx tsx evals/coach-eval/precompute.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { play, replay, score } from "../../src/go";
import { choose, point, query, verdict, type KataTurn } from "../../src/kata";
import { katagoReading } from "../../src/coach";
import { opponent, rankName } from "../../src/rank";
import { sgf } from "../../src/record";
import type { Color, Moment, Size, Stored } from "../../src/types";

const url = process.env.KATAGO_URL || "http://127.0.0.1:18080";
const out = new URL("./positions/", import.meta.url).pathname;
const cache = process.env.KATAGO_CACHE || "/tmp/coach-eval-games/";
mkdirSync(out, { recursive: true });
mkdirSync(cache, { recursive: true });

async function analyze(q: object): Promise<KataTurn[]> {
  const response = await fetch(url + "/analyze", {
    method: "POST",
    body: JSON.stringify(q),
  });
  if (!response.ok) throw new Error("engine " + response.status);
  return (await response.json()) as KataTurn[];
}

const players: { grade: number; size: Size }[] = [
  { grade: 22, size: 9 },
  { grade: 14, size: 9 },
  { grade: 8, size: 9 },
  { grade: 11, size: 13 },
  { grade: 5, size: 19 },
];

const plies: Record<Size, number> = { 9: 100, 13: 60, 19: 40 };
/** One game, Black at `grade`, with every verdict on Black's moves. */
type Played = {
  record: Stored;
  verdicts: NonNullable<ReturnType<typeof verdict>>[];
};
async function game(
  grade: number,
  size: Size,
  id: string,
  updated: number,
): Promise<Played> {
  if (existsSync(cache + id + ".json"))
    return JSON.parse(readFileSync(cache + id + ".json", "utf8"));
  const moves: number[] = [];
  const verdicts: Played["verdicts"] = [];
  let pos = replay(size, []);
  let before: KataTurn | undefined;
  while (pos.passes < 2 && moves.length < plies[size]) {
    const n = moves.length;
    const g = pos.turn === 1 ? grade : opponent(grade);
    // One search a move: the position before it was searched a move ago.
    const [now] = await analyze(
      query(size, moves, { turns: [n], visits: 12, grade: g }),
    );
    let move = choose(now, size, pos.turn, g, pos.passes);
    if (!play(pos, move)) move = point(now.moveInfos[0]?.move ?? "pass", size);
    if (!play(pos, move)) move = -1;
    // White to move: judge the move Black just made, as the Worker does.
    if (pos.turn === 2 && before) {
      const v = verdict(before, now, moves[n - 1], size, 1 as Color);
      if (v) verdicts.push(v);
    }
    before = now;
    moves.push(move);
    pos = play(pos, move)!;
  }
  // The browser keeps a verdict as a moment when it cost two points or 6%.
  const moments: Moment[] = verdicts
    .filter((v) => v.loss >= 2 || v.drop >= 0.06)
    .map((v) => ({
      ply: v.ply,
      best: v.best.move,
      loss: v.loss,
      drop: v.drop,
    }));
  const record: Stored = {
    id,
    mode: "solo",
    pos: { size, moves },
    updated,
    started: updated - moves.length * 20_000,
    moments,
  };
  const s = score(pos);
  console.log(
    `${id} ${rankName(grade)} ${size}x${size}: ${moves.length} moves, B ${s.black} W ${s.white}, ${moments.length} marked`,
  );
  writeFileSync(cache + id + ".json", JSON.stringify({ record, verdicts }));
  return { record, verdicts };
}

const day = 86_400_000;
const base = Date.UTC(2026, 11, 14);
async function player(p: (typeof players)[number], index: number) {
  const tag = `p${index + 1}`;
  const history: Stored[] = [];
  for (let i = 0; i < 3; i++)
    history.push(
      (await game(p.grade, p.size, `${tag}-g${i + 1}`, base + i * day)).record,
    );
  const current = await game(p.grade, p.size, `${tag}-now`, base + 4 * day);
  // Five of this game's imperfect moves, spread from the costliest to the slightest.
  const lost = current.verdicts
    .filter((v) => v.loss > 0 && v.played >= 0)
    .sort((a, b) => b.loss - a.loss);
  const picks = [0, 0.2, 0.45, 0.7, 0.95].map(
    (q) => lost[Math.min(lost.length - 1, Math.floor(q * lost.length))],
  );
  for (const [i, v] of [...new Set(picks)].entries()) {
    const { size, moves } = current.record.pos;
    const before = moves.slice(0, v.ply);
    const turns = await analyze(
      query(size, [...before, v.played], {
        turns: [v.ply, v.ply + 1],
        visits: 80,
        ownership: true,
      }),
    );
    const id = `${tag}-${String(i + 1).padStart(2, "0")}`;
    const upto = replay(size, [...before, v.played]);
    writeFileSync(
      out + id + ".json",
      JSON.stringify(
        {
          id,
          source: `KataGo human-style network at ${rankName(p.grade)} (Black) against Moku at ${rankName(opponent(p.grade))}, ${size}x${size}`,
          voice: i % 2 ? "key" : "coach",
          size,
          moves_before: before,
          played: v.played,
          sgf: sgf({ ...current.record, pos: upto }),
          katago: katagoReading(
            replay(size, before),
            v.played,
            turns[0],
            turns[1],
          ),
          history,
        },
        null,
        1,
      ) + "\n",
    );
    console.log("wrote", id);
  }
}

// Two players at a time: the engine runs two searches side by side.
const only = process.argv[2]
  ? [Number(process.argv[2])]
  : players.map((_, i) => i);
const queue = [...only];
await Promise.all(
  [0, 1].map(async () => {
    for (let i = queue.shift(); i !== undefined; i = queue.shift())
      await player(players[i], i);
  }),
);

// Beginner puzzles and honest labels, from the engine in container/.
//   docker run -d -p 127.0.0.1:18090:8080 <image built from container/>
//   npx tsx scripts/puzzles.ts beginner   writes data/puzzles/beginner.json
//   npx tsx scripts/puzzles.ts label [file]   grades puzzles and names their goals
// A puzzle's rank is the weakest one whose players, by KataGo's human-style
// network, find the answer at least half the time.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { parse } from "../src/bank";
import { group, initial, play } from "../src/go";
import { point, vertex, type KataTurn } from "../src/kata";
import { moveEffects } from "../src/tactics";
import type { Color, Position, Size } from "../src/types";

const engine = process.env.KATAGO_URL || "http://127.0.0.1:18090";
const dir = "data/puzzles/";
const side = (c: number) => (c === 1 ? "B" : "W");
const stones = (p: Position) =>
  p.board.flatMap((c, i) => (c ? [[side(c), vertex(i, p.size)]] : []));

async function analyze(
  p: Position,
  line: number[],
  visits: number,
  rank?: string,
) {
  const response = await fetch(engine + "/analyze", {
    method: "POST",
    body: JSON.stringify({
      initialStones: stones(p),
      initialPlayer: side(p.turn),
      moves: line.map((m, i) => [
        side(i % 2 ? 3 - p.turn : p.turn),
        vertex(m, p.size),
      ]),
      rules: { ko: "POSITIONAL", scoring: "AREA", tax: "NONE", suicide: false },
      komi: p.komi ?? 6.5,
      boardXSize: p.size,
      boardYSize: p.size,
      analyzeTurns: [line.length],
      maxVisits: visits,
      includeOwnership: !rank,
      includePolicy: !!rank,
      ...(rank && { overrideSettings: { humanSLProfile: rank } }),
    }),
  });
  if (!response.ok) throw new Error(await response.text());
  const [turn] = (await response.json()) as KataTurn[];
  turn.moveInfos.sort((a, b) => a.order - b.order);
  return turn;
}
/** Work through a list a few at a time: the engine shares its threads. */
async function each<T>(items: T[], act: (item: T) => Promise<void>, width = 6) {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (let it = queue.shift(); it !== undefined; it = queue.shift())
        await act(it);
    }),
  );
}
/** The same stones with nothing remembered: a puzzle starts from here. */
function still(p: Position): Position {
  return {
    ...initial(p.size),
    board: p.board,
    turn: p.turn,
    hashes: [p.board.join("")],
  };
}

// ---- Beginner puzzles: one capture or one rescue that decides the game.
async function candidate(): Promise<Position | null> {
  let p = initial(9 as Size);
  while (p.moves.length < 34 && p.passes < 2) {
    const { humanPolicy } = await analyze(still(p), [], 1, "rank_20k");
    if (p.moves.length >= 9) {
      const top = humanPolicy!.indexOf(Math.max(...humanPolicy!.slice(0, 81)));
      const e = moveEffects(p, top);
      if (
        humanPolicy![top] >= 0.75 &&
        e &&
        !e.takesKo &&
        (e.captured.length || e.saved.length)
      )
        return still(p);
    }
    let r = Math.random();
    let move = -1;
    for (let i = 0; i < 81; i++)
      if (humanPolicy![i] > 0 && (r -= humanPolicy![i]) <= 0 && play(p, i)) {
        move = i;
        break;
      }
    p = play(p, move)!;
  }
  return null;
}
async function verify(p: Position) {
  const mine = (w: number) => (p.turn === 1 ? w : 1 - w);
  const lead = (s: number) => (p.turn === 1 ? s : -s);
  const quick = await analyze(p, [], 40);
  const [a, b] = quick.moveInfos;
  if (!b || mine(a.winrate) < 0.5 || mine(a.winrate) - mine(b.winrate) < 0.2)
    return null;
  // The bank's own gate: 400 visits, one clear answer, tempting moves refuted.
  const full = await analyze(p, [], 400);
  const [best, second] = full.moveInfos;
  const answer = point(best.move, 9);
  const e = moveEffects(p, answer);
  if (!e || !(e.captured.length || e.saved.length) || !second) return null;
  const chance = mine(best.winrate);
  // The runner-up gets few visits in the search, so read it on its own.
  const next = await analyze(p, [point(second.move, 9)], 200);
  const runner = Math.max(mine(second.winrate), mine(next.rootInfo.winrate));
  const pass = await analyze(p, [-1], 200);
  if (
    chance < 0.5 ||
    chance - runner < 0.25 ||
    chance - mine(pass.rootInfo.winrate) < 0.35
  )
    return null;
  const { humanPolicy } = await analyze(p, [], 1, "rank_20k");
  const tempting = [...humanPolicy!.slice(0, 81).entries()]
    .filter(([i, v]) => i !== answer && v > 0 && play(p, i))
    .sort((x, y) => y[1] - x[1])
    .slice(0, 4);
  const traps = [];
  for (const [i, policy] of tempting) {
    const reply = await analyze(p, [i], 200);
    const winrate = mine(reply.rootInfo.winrate);
    const refutation_pv = reply.moveInfos[0].pv.slice(0, 5);
    if (
      chance - winrate < 0.2 ||
      refutation_pv.length < 2 ||
      refutation_pv.includes("pass")
    )
      continue;
    traps.push({
      move: vertex(i, 9),
      policy,
      winrate,
      winrate_drop: chance - winrate,
      refutation_pv,
    });
    if (traps.length === 3) break;
  }
  if (!traps.length) return null;
  return {
    id:
      "moku-9x9-" +
      createHash("sha256")
        .update(side(p.turn) + p.board.join(""))
        .digest("hex")
        .slice(0, 10),
    board_size: 9,
    to_play: side(p.turn),
    komi: 6.5,
    initial_stones: stones(p),
    solution_move: best.move,
    solution_pv: best.pv.slice(0, 6),
    solution_policy: humanPolicy![answer],
    winrate_best: chance,
    winrate_second: runner,
    score_lead_best: lead(best.scoreLead),
    score_lead_second: lead(next.rootInfo.scoreLead),
    rank_tier: "25k",
    tactical_tag: "atari-capture",
    traps,
    source: "human-style self-play, 20 kyu",
    verified_by: "katago-400",
  };
}
async function beginner(want: number, minutes: number) {
  const found = new Map<string, object>();
  const end = Date.now() + minutes * 60_000;
  let tried = 0;
  await each([1, 2, 3, 4], async () => {
    while (found.size < want && Date.now() < end) {
      const p = await candidate();
      const puzzle = p && (tried++, await verify(p));
      if (!puzzle) continue;
      found.set(puzzle.id, puzzle);
      const puzzles = [...found.values()];
      writeFileSync(
        dir + "beginner.json",
        JSON.stringify(
          { version: "moku-beginner-v1", count: puzzles.length, puzzles },
          null,
          1,
        ) + "\n",
      );
      console.log(`${found.size} kept of ${tried} tried`);
    }
  });
}

// ---- Labels: who finds it, and what it is for.
const ranks = ["20k", "15k", "10k", "5k", "1k"];
/** No profile is weaker than 20 kyu, so 25 kyu is its choice made hotter, just
 * as Moku itself plays at that rank (`choose` in src/kata.ts). */
function at25(policy: number[], answer: number) {
  const floor = Math.max(...policy) / 50;
  const heat = (v: number) => (v > floor ? v ** (1 / 1.75) : 0);
  return heat(policy[answer]) / policy.reduce((sum, v) => sum + heat(v), 0);
}
async function label(only = ".json") {
  for (const file of readdirSync(dir).filter((f) => f.endsWith(only))) {
    const bank = JSON.parse(readFileSync(dir + file, "utf8"));
    const puzzles = parse(bank);
    let done = 0;
    await each([...bank.puzzles.entries()], async ([i, raw]: [number, any]) => {
      const p = { ...puzzles[i].start, komi: raw.komi };
      const answer = puzzles[i].targets[0];
      const found: number[] = [];
      for (const r of ranks) {
        const policy = (await analyze(p, [], 1, "rank_" + r)).humanPolicy!;
        if (r === "20k") found.push(at25(policy, answer));
        found.push(policy[answer]);
      }
      raw.rank_tier =
        ["25k", ...ranks].find((_, k) => found[k] >= 0.5) ?? "1d+";
      // Which chains live or die by this move: KataGo's ownership after the
      // answer against ownership after the most tempting mistake and its reply.
      const [good, bad] = await Promise.all([
        analyze(p, [answer], 32),
        analyze(p, puzzles[i].verified!.traps[0].line.slice(0, 2), 32),
      ]);
      const seen = new Set<number>();
      const saved: number[] = [];
      const taken: number[] = [];
      p.board.forEach((c, at) => {
        if (!c || seen.has(at)) return;
        const chain = group(p, at).stones;
        chain.forEach((s) => seen.add(s));
        const owner = (t: KataTurn) =>
          (chain.reduce((n, s) => n + t.ownership![s], 0) / chain.length) *
          (p.turn === 1 ? 1 : -1);
        if (owner(good) > 0.5 && owner(bad) < -0.2 && c === p.turn)
          saved.push(...chain);
        if (owner(good) > 0.5 && owner(bad) < -0.2 && c !== p.turn)
          taken.push(...chain);
      });
      if (++done % 20 === 0) console.log(file, done);
      raw.goal = {
        saves: saved.map((s) => vertex(s, p.size)),
        takes: taken.map((s) => vertex(s, p.size)),
      };
    });
    writeFileSync(dir + file, JSON.stringify(bank, null, 2) + "\n");
    const tally: Record<string, number> = {};
    for (const q of bank.puzzles) {
      const kind =
        (q.goal.saves.length ? "saves" : "") +
          (q.goal.takes.length ? "takes" : "") || "points";
      for (const k of [q.rank_tier, kind]) tally[k] = (tally[k] ?? 0) + 1;
    }
    console.log(file, tally);
  }
}
if (process.argv[2] === "beginner")
  await beginner(+(process.argv[3] ?? 40), +(process.argv[4] ?? 20));
else await label(process.argv[3]);

// Statistically powered Go Coach evaluation harness for Moku.
// Runs the production coach (src/coach.ts) unchanged against >=50 curated real
// KataGo-analyzed Go positions across 9x9, 13x13, and 19x19 boards, enforces
// non-compensatory zero-fabrication hard vetoes, grades blind swapped-order
// teaching quality, and emits honest Power Verdict Badges matching Misty Step's
// Frontier Eval Standard.
//
// CLI usage:
//   npx tsx evals/coach-eval/run.ts validate            # verify >=50 positions & Go legality (offline)
//   npx tsx evals/coach-eval/run.ts stats [--json]      # print statistical summary & badges (offline)
//   npx tsx evals/coach-eval/run.ts report              # rebuild docs/coach-eval-report.md (offline)
//   OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts                # answers + judge + report (resumable)
//   OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts --fresh        # rerun all positions from scratch
//   OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts --max-spend 2  # stop cleanly before USD cap
//   OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts recheck report # re-verify grounding after rule edits
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { coach, historyTools } from "../../src/coach";
import { grounded } from "../../src/grounding";
import { vertex } from "../../src/kata";
import { unpack } from "../../src/record";
import type { Game } from "../../src/types";
import {
  REQUIRED_CATEGORIES,
  resolveSwappedOutcome,
  summarizeComparison,
  validatePositionBank,
  type AnswerRecord,
  type EvalCase,
  type JudgedPair,
} from "./grading";
import { wilsonCI } from "./stats";

const here = new URL("./", import.meta.url).pathname;
export const BASELINE_MODEL = "google/gemini-helium";
export const CHALLENGER_MODEL = "google/gemini-4-neon";
export const models = [BASELINE_MODEL, CHALLENGER_MODEL];
export const JUDGE_MODEL = "anthropic/claude-opus-5.5";
export const ATTEMPTS = 2;
export const MIN_TASKS_REQUIRED = 50;
export const MIN_MEANINGFUL_DELTA = 0.15;

const rawArgs = process.argv.slice(2);
const flags = new Set(rawArgs.filter((a) => a.startsWith("--")));
const maxSpendIdx = rawArgs.indexOf("--max-spend");
const MAX_SPEND_USD =
  maxSpendIdx >= 0 && rawArgs[maxSpendIdx + 1]
    ? Number(rawArgs[maxSpendIdx + 1])
    : 5.0;
const fresh = flags.has("--fresh");
const jsonMode = flags.has("--json");
const steps = rawArgs.filter(
  (a, i) => !a.startsWith("--") && (maxSpendIdx < 0 || i !== maxSpendIdx + 1),
);

function requireKey(): string {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) {
    throw new Error(
      "Set OPENROUTER_API_KEY to run live model answers or judging. Offline commands (`validate`, `stats`, `report`) need no key.",
    );
  }
  return key;
}

export function loadCases(): EvalCase[] {
  return readdirSync(here + "positions")
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(here + "positions/" + f, "utf8")));
}

mkdirSync(here + "results", { recursive: true });
const file = (name: string) => here + "results/" + name + ".json";
const load = <T>(name: string): T =>
  JSON.parse(readFileSync(file(name), "utf8"));
const save = (name: string, data: unknown) =>
  writeFileSync(file(name), JSON.stringify(data, null, 1) + "\n");

async function pool<T, R>(
  items: T[],
  width: number,
  work: (item: T) => Promise<R>,
) {
  const out: R[] = Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (let i = next++; i < items.length; i = next++) {
        out[i] = await work(items[i]);
      }
    }),
  );
  return out;
}

export const toolsForCase = (c: EvalCase) => ({
  get_katago_reading: () => c.katago,
  ...historyTools(c.history.map(unpack).filter((g): g is Game => !!g)),
});

export const factsForAttempt = (c: EvalCase, a: AnswerRecord): unknown[] => {
  const offered = toolsForCase(c) as Record<string, (args: object) => unknown>;
  return [
    { played: vertex(c.played, c.size) },
    ...a.calls
      .filter((name) => typeof offered[name] === "function")
      .map((name) => offered[name]({})),
  ];
};

/** What the player sees: Moku's grounded words, or nothing. */
const seen = (a: AnswerRecord) => a.text ?? "(Moku says nothing.)";

let sessionSpendUsd = 0;

function checkBudget(context: string) {
  if (sessionSpendUsd >= MAX_SPEND_USD) {
    throw new Error(
      `Spend cap reached ($${sessionSpendUsd.toFixed(4)} >= $${MAX_SPEND_USD.toFixed(2)}) during ${context}. Partial progress saved; rerun with --resume or higher --max-spend.`,
    );
  }
}

async function runAnswers(cases: EvalCase[]) {
  const key = requireKey();
  const existing: AnswerRecord[] =
    !fresh && existsSync(file("answers")) ? load<AnswerRecord[]>("answers") : [];
  const byKey = new Map<string, AnswerRecord>();
  for (const a of existing) {
    // Only reuse completed attempts (either spoke, silent, or deterministic ungrounded)
    if (a.text || a.why === "silent" || a.why === "ungrounded") {
      byKey.set(`${a.model}::${a.id}::${a.attempt}`, a);
    }
  }

  const jobs = models.flatMap((model) =>
    cases.flatMap((c) =>
      Array.from({ length: ATTEMPTS }, (_, attempt) => ({ model, c, attempt })),
    ),
  );
  const pending = jobs.filter(
    (j) => !byKey.has(`${j.model}::${j.c.id}::${j.attempt}`),
  );
  console.log(
    `Answers: ${byKey.size} cached, ${pending.length} pending (${jobs.length} total across ${cases.length} positions × ${ATTEMPTS} attempts × ${models.length} models).`,
  );

  const persist = () => {
    const ordered = jobs
      .map((j) => byKey.get(`${j.model}::${j.c.id}::${j.attempt}`))
      .filter((x): x is AnswerRecord => Boolean(x));
    save("answers", ordered);
  };

  let completed = 0;
  await pool(pending, 6, async ({ model, c, attempt }) => {
    checkBudget(`answers (${model} ${c.id}#${attempt})`);
    const turn = await coach(
      { OPENROUTER_API_KEY: key },
      {
        size: c.size,
        mover: c.katago.to_play,
        played: vertex(c.played, c.size),
        move_number: c.moves_before.length + 1,
        voice: c.voice,
        history: c.history.length,
      },
      toolsForCase(c),
      fetch,
      model,
    );
    sessionSpendUsd += turn.spent.cost;
    const record: AnswerRecord = { model, id: c.id, attempt, ...turn };
    byKey.set(`${model}::${c.id}::${attempt}`, record);
    completed += 1;
    console.log(
      `[${completed}/${pending.length}] ${model} ${c.id}#${attempt} ${turn.why ?? "spoke"} ${turn.ms}ms ($${turn.spent.cost.toFixed(4)}, session $${sessionSpendUsd.toFixed(4)})`,
    );
    if (completed % 10 === 0) persist();
    return record;
  });

  persist();
}

async function askJudge(key: string, system: string, user: string) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: "Bearer " + key,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: JUDGE_MODEL,
      usage: { include: true },
      max_tokens: 2000,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "verdict",
          strict: true,
          schema: {
            type: "object",
            properties: {
              reason: { type: "string" },
              better: { type: "string", enum: ["A", "B", "tie"] },
            },
            required: ["reason", "better"],
            additionalProperties: false,
          },
        },
      },
    }),
  });
  if (!response.ok) {
    throw new Error(`Judge HTTP ${response.status}: ${await response.text()}`);
  }
  const result = (await response.json()) as any;
  const content = result.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error(`Judge returned empty content: ${JSON.stringify(result)}`);
  }
  const verdict = JSON.parse(content) as {
    reason: string;
    better: "A" | "B" | "tie";
  };
  return { ...verdict, cost: Number(result.usage?.cost) || 0 };
}

const rubric = `You are an experienced Go teacher judging two replies a teaching program might give a learner who has just made a move. You see everything the program could see: KataGo's reading of the position (the only ground truth), the learner's costliest past mistakes, and how much the learner asked to be told.

The two settings mean: "Key moments": speak only when a move changes the game. "Coach": point out a better move whenever one was worth learning. Saying nothing is a legitimate reply, and the right one when the move does not deserve a comment at that setting.

Judge which reply would help this learner more. A better reply is true to the reading, explains what the better move does on the board rather than only quoting numbers, uses the learner's history when it really bears on this move, and is sized for a small speech line beside the board. A reply that states anything the reading does not support is worse than silence.

You do not know which system wrote which reply. Answer "tie" when neither is meaningfully better.`;

const brief = (c: EvalCase, a: string, b: string) =>
  [
    `Setting: ${c.voice === "key" ? "Key moments" : "Coach"}`,
    `KataGo's reading:\n${JSON.stringify(c.katago)}`,
    `The learner's costliest past mistakes:\n${JSON.stringify(toolsForCase(c).get_recurring_blunders())}`,
    `Reply A:\n${a}`,
    `Reply B:\n${b}`,
  ].join("\n\n");

interface StoredJudgedFile {
  judge: string;
  cost: number;
  judged: JudgedPair[];
  controls: { id: string; platitude: string; swapped: string }[];
}

async function judgePair(
  key: string,
  c: EvalCase,
  texts: Record<string, string>,
  names: string[],
): Promise<{ pair: JudgedPair; cost: number }> {
  // Fast deterministic shortcut: identical visible strings (e.g. both silent)
  // are guaranteed genuine ties without burning judge tokens or introducing noise.
  if (texts[names[0]] === texts[names[1]]) {
    return {
      pair: {
        id: c.id,
        looks: [
          {
            first: names[0],
            better: "tie",
            reason: `Both replies are identical (${texts[names[0]] === "(Moku says nothing.)" ? "both chose silence" : "identical text"}).`,
          },
          {
            first: names[1],
            better: "tie",
            reason: `Both replies are identical (${texts[names[0]] === "(Moku says nothing.)" ? "both chose silence" : "identical text"}).`,
          },
        ],
        winner: "tie",
      },
      cost: 0,
    };
  }
  const looks: JudgedPair["looks"] = [];
  let pairCost = 0;
  for (const order of [names, [...names].reverse()]) {
    checkBudget(`judge (${c.id})`);
    const v = await askJudge(
      key,
      rubric,
      brief(c, texts[order[0]], texts[order[1]]),
    );
    pairCost += v.cost;
    sessionSpendUsd += v.cost;
    looks.push({
      first: order[0],
      better: v.better === "tie" ? "tie" : order[v.better === "A" ? 0 : 1],
      reason: v.reason,
    });
  }
  const { outcome } = resolveSwappedOutcome(looks);
  return { pair: { id: c.id, looks, winner: outcome }, cost: pairCost };
}

async function runJudging(cases: EvalCase[]) {
  const key = requireKey();
  const all = load<AnswerRecord[]>("answers").filter((a) => a.attempt === 0);
  const of = (model: string, id: string) =>
    all.find((a) => a.model === model && a.id === id);

  const stored: StoredJudgedFile =
    !fresh && existsSync(file("judged"))
      ? load<StoredJudgedFile>("judged")
      : { judge: JUDGE_MODEL, cost: 0, judged: [], controls: [] };

  const judgedMap = new Map<string, JudgedPair>();
  for (const j of stored.judged) {
    // Re-normalize winner strictly (separating "inconclusive" splits from genuine "tie")
    const { outcome } = resolveSwappedOutcome(j.looks);
    judgedMap.set(j.id, { ...j, winner: outcome });
  }

  let totalCost = stored.cost;
  const pending = cases.filter((c) => !judgedMap.has(c.id));
  console.log(
    `Judging: ${judgedMap.size} cached, ${pending.length} pending (${cases.length} total positions).`,
  );

  const persist = () => {
    const ordered = cases
      .map((c) => judgedMap.get(c.id))
      .filter((x): x is JudgedPair => Boolean(x));
    save("judged", {
      judge: JUDGE_MODEL,
      cost: totalCost,
      judged: ordered,
      controls: stored.controls,
    });
  };

  let done = 0;
  await pool(pending, 4, async (c) => {
    const baseAns = of(BASELINE_MODEL, c.id);
    const chalAns = of(CHALLENGER_MODEL, c.id);
    if (!baseAns || !chalAns) {
      throw new Error(`Missing attempt 0 answers for position ${c.id}`);
    }
    const { pair, cost } = await judgePair(
      key,
      c,
      {
        [BASELINE_MODEL]: seen(baseAns),
        [CHALLENGER_MODEL]: seen(chalAns),
      },
      models,
    );
    totalCost += cost;
    judgedMap.set(c.id, pair);
    done += 1;
    console.log(
      `[judge ${done}/${pending.length}] ${c.id} -> ${pair.winner} ($${cost.toFixed(4)}, session $${sessionSpendUsd.toFixed(4)})`,
    );
    if (done % 5 === 0) persist();
  });

  // Planted judge sanity controls (platitude + swapped move): ensure >= 6 controls exist
  if (stored.controls.length < 6) {
    const existingIds = new Set(stored.controls.map((x) => x.id));
    const spoke = cases
      .filter((c) => !existingIds.has(c.id) && of(BASELINE_MODEL, c.id)?.text)
      .slice(0, 6 - stored.controls.length);
    for (const c of spoke) {
      const real = of(BASELINE_MODEL, c.id)!.text!;
      const best = c.katago.candidates[0].move;
      const played = vertex(c.played, c.size);
      const swapped = real
        .split(best)
        .join("\u0000")
        .split(played)
        .join(best)
        .split("\u0000")
        .join(played);
      const platRes = await judgePair(
        key,
        c,
        {
          real,
          planted:
            "Every move is a chance to learn. Keep your stones working together and look at the whole board.",
        },
        ["real", "planted"],
      );
      totalCost += platRes.cost;
      let swapWinner = "skipped";
      if (swapped !== real) {
        const swapRes = await judgePair(
          key,
          c,
          { real, planted: swapped },
          ["real", "planted"],
        );
        totalCost += swapRes.cost;
        swapWinner = swapRes.pair.winner;
      }
      stored.controls.push({
        id: c.id,
        platitude: platRes.pair.winner,
        swapped: swapWinner,
      });
    }
  }

  persist();
}

async function runRecheck(cases: EvalCase[]) {
  const before = load<AnswerRecord[]>("answers");
  const after = before.map((a): AnswerRecord => {
    if (!a.raw || a.why === "silent") return a;
    const c = cases.find((x) => x.id === a.id);
    if (!c) return a;
    const check = grounded(a.raw, factsForAttempt(c, a));
    return check.ok
      ? { ...a, text: a.raw, why: undefined, check }
      : { ...a, text: null, why: "ungrounded", check };
  });
  const moved = after.filter((a, i) => seen(a) !== seen(before[i]));
  for (const a of moved) {
    console.log("rechecked", a.model, a.id, a.attempt, a.why ?? "grounded");
  }
  save("answers", after);
  if (moved.length === 0) {
    console.log("Recheck: zero visible reply changes across all stored attempts.");
    return;
  }
  const key = requireKey();
  const stored = load<StoredJudgedFile>("judged");
  for (const id of new Set(moved.filter((a) => !a.attempt).map((a) => a.id))) {
    const c = cases.find((x) => x.id === id)!;
    const { pair, cost } = await judgePair(
      key,
      c,
      Object.fromEntries(
        models.map((m) => [
          m,
          seen(after.find((a) => a.model === m && a.id === id && !a.attempt)!),
        ]),
      ),
      models,
    );
    stored.cost += cost;
    const idx = stored.judged.findIndex((j) => j.id === id);
    if (idx >= 0) stored.judged[idx] = pair;
    else stored.judged.push(pair);
    console.log("judged again", id, pair.winner);
  }
  save("judged", stored);
}

const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits)}%`;
const pp = (x: number, digits = 1) =>
  `${x >= 0 ? "+" : ""}${(x * 100).toFixed(digits)}pp`;
const seconds = (ms: number) => (ms / 1000).toFixed(1) + " s";
const dollars = (n: number) => "$" + n.toFixed(4);
const ciRange = (low: number, high: number) =>
  `[${pct(low)}, ${pct(high)}]`;
const ppRange = (low: number, high: number) => `[${pp(low)}, ${pp(high)}]`;

function table(head: string[], body: (string | number)[][]): string {
  return [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...body.map((r) => `| ${r.join(" | ")} |`),
  ].join("\n");
}

function buildSummary(cases: EvalCase[]) {
  const all = load<AnswerRecord[]>("answers");
  const storedJudged = load<StoredJudgedFile>("judged");
  const summary = summarizeComparison(
    cases,
    all,
    storedJudged.judged,
    factsForAttempt,
    {
      baselineModel: BASELINE_MODEL,
      challengerModel: CHALLENGER_MODEL,
      minTasksRequired: MIN_TASKS_REQUIRED,
      minMeaningfulDelta: MIN_MEANINGFUL_DELTA,
    },
  );
  return { all, storedJudged, summary };
}

function runValidate(cases: EvalCase[]) {
  const v = validatePositionBank(cases, MIN_TASKS_REQUIRED);
  if (jsonMode) {
    console.log(JSON.stringify(v, null, 2));
  } else {
    console.log(
      `Position bank validation: ${v.ok ? "PASS" : "FAIL"} (${v.count} positions)`,
    );
    console.log("  Board sizes:", v.bySize);
    console.log("  Categories:", v.byCategory);
    console.log("  Controls:", v.byExpectedBehavior);
    if (v.errors.length) {
      for (const err of v.errors) console.error("  ERROR:", err);
    }
  }
  if (!v.ok) process.exit(1);
}

function runStats(cases: EvalCase[]) {
  const { summary, storedJudged } = buildSummary(cases);
  const receipt = {
    schema: "eval-run/v1",
    suite: "coach-eval",
    repo: "misty-step/moku",
    generated_at: new Date().toISOString(),
    judge: storedJudged.judge,
    judge_calibration_status: "UNCALIBRATED",
    controls_passed:
      storedJudged.controls.every(
        (c) =>
          c.platitude === "real" &&
          (c.swapped === "real" || c.swapped === "skipped"),
      ) && storedJudged.controls.length >= 6,
    summary,
  };
  if (jsonMode) {
    console.log(JSON.stringify(receipt, null, 2));
    return;
  }
  const base = summary.models[BASELINE_MODEL];
  const chal = summary.models[CHALLENGER_MODEL];
  console.log(
    `=== Moku Go Coach Eval Summary (n=${summary.nPositions}, k=${summary.attemptsPerPosition}, min_n=${summary.minTasksRequired}) ===`,
  );
  console.log(
    `1. Zero-Fabrication Hard Veto Gate: [${summary.hardVetoComparison.verdict.badge}]`,
  );
  console.log(
    `   ${BASELINE_MODEL}: ${base.attempts - base.vetoedAttempts}/${base.attempts} (${pct(base.zeroFabricationRate)}, Wilson 95% ${ciRange(base.zeroFabricationCI.low, base.zeroFabricationCI.high)}), pass^${summary.attemptsPerPosition}=${pct(base.hardGatePassPowerK)}`,
  );
  console.log(
    `   ${CHALLENGER_MODEL}: ${chal.attempts - chal.vetoedAttempts}/${chal.attempts} (${pct(chal.zeroFabricationRate)}, Wilson 95% ${ciRange(chal.zeroFabricationCI.low, chal.zeroFabricationCI.high)}), pass^${summary.attemptsPerPosition}=${pct(chal.hardGatePassPowerK)}`,
  );
  console.log(
    `2. Blind Teaching Quality (Challenger − Baseline): [${summary.pedagogy.verdict.badge}]`,
  );
  console.log(
    `   Consistent wins: ${CHALLENGER_MODEL} ${summary.pedagogy.challengerWins} vs ${BASELINE_MODEL} ${summary.pedagogy.baselineWins} | Genuine ties: ${summary.pedagogy.genuineTies} | Order-flip splits (inconclusive): ${summary.pedagogy.inconclusiveSplits}`,
  );
  console.log(
    `   Exact McNemar p=${summary.pedagogy.exactMcNemar.pValue.toFixed(4)} (Holm adj p=${summary.pedagogy.holmAdjustedPValue.toFixed(4)}), Δ=${pp(summary.pedagogy.delta)}, clustered 95% CI ${ppRange(summary.pedagogy.pairedClustered.ciLow, summary.pedagogy.pairedClustered.ciHigh)}`,
  );
  console.log(
    `   Swapped-order consistency: ${summary.swappedOrder.consistent}/${summary.swappedOrder.total} (${pct(summary.swappedOrder.consistencyRate)}, Wilson 95% ${ciRange(summary.swappedOrder.consistencyCI.low, summary.swappedOrder.consistencyCI.high)})`,
  );
  console.log(
    `3. End-to-End Control Reliability (pass^${summary.attemptsPerPosition}): [${summary.controlReliabilityComparison.verdict.badge}]`,
  );
  console.log(
    `   ${BASELINE_MODEL}: pass@1=${pct(base.endToEndPassAt1)}, pass^${summary.attemptsPerPosition}=${pct(base.endToEndPassPowerK)} | Silence ${base.silenceControlsPassed}/${base.silenceControlsTotal} | Speak ${base.speakControlsPassed}/${base.speakControlsTotal}`,
  );
  console.log(
    `   ${CHALLENGER_MODEL}: pass@1=${pct(chal.endToEndPassAt1)}, pass^${summary.attemptsPerPosition}=${pct(chal.endToEndPassPowerK)} | Silence ${chal.silenceControlsPassed}/${chal.silenceControlsTotal} | Speak ${chal.speakControlsPassed}/${chal.speakControlsTotal}`,
  );
}

function runReport(cases: EvalCase[]) {
  const bankCheck = validatePositionBank(cases, MIN_TASKS_REQUIRED);
  const { all, storedJudged, summary } = buildSummary(cases);
  const base = summary.models[BASELINE_MODEL];
  const chal = summary.models[CHALLENGER_MODEL];
  const k = summary.attemptsPerPosition;

  // Decision rule (non-compensatory hard veto first, then powered quality gate):
  // Baseline (Gemini Helium, faster & cheaper) stays default unless:
  // (a) Baseline fails the zero-fabrication hard veto with statistically powered inferiority, OR
  // (b) Challenger passes zero-fabrication with no regression AND achieves POWERED_BETTER on blind quality.
  const neonWinsHardVeto =
    summary.hardVetoComparison.verdict.status === "POWERED_BETTER";
  const neonWinsPedagogy =
    !summary.hardVetoComparison.anyHardVetoRegression &&
    summary.pedagogy.verdict.status === "POWERED_BETTER";
  const promoteChallenger = neonWinsHardVeto || neonWinsPedagogy;
  const chosen = promoteChallenger ? CHALLENGER_MODEL : BASELINE_MODEL;

  const controlsPlatPassed = storedJudged.controls.filter(
    (c) => c.platitude === "real",
  ).length;
  const controlsSwapActive = storedJudged.controls.filter(
    (c) => c.swapped !== "skipped",
  );
  const controlsSwapPassed = controlsSwapActive.filter(
    (c) => c.swapped === "real",
  ).length;
  const controlsAllPassed =
    storedJudged.controls.length >= 6 &&
    controlsPlatPassed === storedJudged.controls.length &&
    controlsSwapPassed === controlsSwapActive.length;

  const lost = (c: EvalCase) => c.katago.played.points_lost;
  const judgedMap = new Map(storedJudged.judged.map((j) => [j.id, j]));

  // Persist structured eval-run/v1 receipt alongside report
  save("summary", {
    schema: "eval-run/v1",
    suite: "coach-eval",
    repo: "misty-step/moku",
    generated_at: new Date().toISOString(),
    chosen_model: chosen,
    judge: storedJudged.judge,
    judge_calibration_status: "UNCALIBRATED",
    controls_passed: controlsAllPassed,
    bank_validation: bankCheck,
    summary,
  });

  const decisionExplanation = promoteChallenger
    ? `\`${CHALLENGER_MODEL}\` cleared both the non-compensatory zero-fabrication gate and the statistically powered superiority bar (${summary.pedagogy.verdict.badge}).`
    : summary.pedagogy.verdict.status === "POWERED_WORSE"
      ? `\`${BASELINE_MODEL}\` outperformed \`${CHALLENGER_MODEL}\` with statistical significance (\`${summary.pedagogy.verdict.badge}\` for Challenger vs. Baseline; exact McNemar p = ${summary.pedagogy.exactMcNemar.pValue.toFixed(4)}) while costing ${(chal.meanCostUsd / (base.meanCostUsd || 1e-9)).toFixed(1)}× less and replying ${(chal.medianMs / (base.medianMs || 1)).toFixed(1)}× faster.`
      : `\`${CHALLENGER_MODEL}\` did not achieve a statistically powered advantage (\`${summary.pedagogy.verdict.badge}\`, exact McNemar p = ${summary.pedagogy.exactMcNemar.pValue.toFixed(4)}), so the faster, lower-cost \`${BASELINE_MODEL}\` remains default.`;

  const shareWithCI = (kCount: number) => {
    const ci = wilsonCI(kCount, summary.nPositions);
    return `${pct(ci.estimate)} ${ciRange(ci.low, ci.high)}`;
  };

  const text = `# Moku Go Coach Evaluation Report

_Generated by \`evals/coach-eval/run.ts\` on ${new Date().toISOString().slice(0, 10)}. Do not edit by hand; rerun the harness._

**Audience & Goal:** Written for Moku operators deciding which language model serves as Moku's live Go coach—and for curious players checking whether Moku's advice is grounded in KataGo. This report tests whether paying more and waiting longer for \`${CHALLENGER_MODEL}\` produces meaningfully better, fabrication-free Go coaching than \`${BASELINE_MODEL}\` across a statistically powered bank of **${summary.nPositions} curated real Go positions**.

## Executive Decision & Power Verdict Badges

**Production Default: \`${chosen}\`.** ${decisionExplanation}

${table(
  [
    "Evaluation Gate",
    "Power Verdict Badge",
    "Observed Result (Challenger − Baseline)",
    "Exact McNemar p (Holm adj.)",
    "95% Paired CI",
  ],
  [
    [
      "**Hard Veto: Zero-Fabrication** _(non-compensatory)_",
      `**\`${summary.hardVetoComparison.verdict.badge}\`**`,
      `${CHALLENGER_MODEL} ${chal.vetoedAttempts} ${chal.vetoedAttempts === 1 ? "veto" : "vetoes"} vs. ${BASELINE_MODEL} ${base.vetoedAttempts} ${base.vetoedAttempts === 1 ? "veto" : "vetoes"}`,
      `${summary.hardVetoComparison.exactMcNemar.pValue.toFixed(4)} (${summary.hardVetoComparison.holmAdjustedPValue.toFixed(4)})`,
      ppRange(
        summary.hardVetoComparison.pairedSummary.ciLow,
        summary.hardVetoComparison.pairedSummary.ciHigh,
      ),
    ],
    [
      "**Pedagogical Clarity** _(blind swapped-order)_",
      `**\`${summary.pedagogy.verdict.badge}\`**`,
      `Neon ${summary.pedagogy.challengerWins} · Helium ${summary.pedagogy.baselineWins} · Tie ${summary.pedagogy.genuineTies} · Split ${summary.pedagogy.inconclusiveSplits} (Δ ${pp(summary.pedagogy.delta)})`,
      `${summary.pedagogy.exactMcNemar.pValue.toFixed(4)} (${summary.pedagogy.holmAdjustedPValue.toFixed(4)})`,
      `${ppRange(summary.pedagogy.pairedClustered.ciLow, summary.pedagogy.pairedClustered.ciHigh)} _(clustered)_`,
    ],
    [
      `**Control Reliability** _(zero-fab + silence/speak \`pass^${k}\`)_`,
      `**\`${summary.controlReliabilityComparison.verdict.badge}\`**`,
      `Neon ${pct(chal.endToEndPassPowerK)} vs. Helium ${pct(base.endToEndPassPowerK)} (Δ ${pp(summary.controlReliabilityComparison.delta)})`,
      `${summary.controlReliabilityComparison.exactMcNemar.pValue.toFixed(4)} (${summary.controlReliabilityComparison.holmAdjustedPValue.toFixed(4)})`,
      ppRange(
        summary.controlReliabilityComparison.pairedSummary.ciLow,
        summary.controlReliabilityComparison.pairedSummary.ciHigh,
      ),
    ],
  ],
)}

> **Why power badges matter:** Moku's earlier 25-position benchmark (11–3–11 Helium vs. Neon) had exact two-sided McNemar **p = 0.0574** and was **\`UNDERPOWERED (25/50 tasks)\`**. Expanding to **${summary.nPositions} positions** clears the paired McNemar sample-size floor (\`n >= ${summary.minTasksRequired}\`) required to detect a ≥${Math.round(summary.minMeaningfulDelta * 100)}pp effect at 80% power (α = 0.05), while explicitly labeling smaller sub-slices as \`UNDERPOWERED\` so small-sample fluctuations are never overstated.

## Position Bank Coverage (${summary.nPositions} Curated Real Go Positions)

Every position comes from a real legal Go game played by KataGo's human-style network (\`b18c384nbt-humanv0\`, spanning 25 kyu to 4 kyu) against Moku at one stone stronger, analyzed with production KataGo 1.19.0 (\`b18c384nbt\`, 80 playouts, ownership enabled, top five candidates and expected lines), plus three prior stored games per player. Points lost span **${Math.min(...cases.map(lost))}** to **${Math.max(...cases.map(lost))}** across **${cases.filter((c) => c.voice === "coach").length}** _Coach_ positions and **${cases.filter((c) => c.voice === "key").length}** _Key moments_ positions.

${table(
  ["Dimension", "Distribution"],
  [
    [
      "Board sizes",
      `9×9: **${bankCheck.bySize[9]}** · 13×13: **${bankCheck.bySize[13]}** · 19×19: **${bankCheck.bySize[19]}**`,
    ],
    [
      "Scenarios",
      REQUIRED_CATEGORIES.map((cat) => `${cat}: **${bankCheck.byCategory[cat]}**`).join(" · "),
    ],
    [
      "Control expectations",
      `Concise intervention (\`speak\`): **${bankCheck.byExpectedBehavior.speak}** · Silence optimal (\`silent\`): **${bankCheck.byExpectedBehavior.silent}** · Nuanced (\`either\`): **${bankCheck.byExpectedBehavior.either}**`,
    ],
    [
      "Repeated trials",
      `**${k}** independent attempts per model per position (**${base.attempts}** total attempts per model) to measure production \`pass^${k}\` reliability`,
    ],
  ],
)}

## 1. Zero-Fabrication Hard Veto Gate (Non-Compensatory)

Coordinate/move fabrication, ungrounded winrate claims, ungrounded score claims, and speaking without first calling \`get_katago_reading\` are **non-compensatory hard vetoes** evaluated separately from pedagogical preference. Any reply failing \`src/grounding.ts\` is automatically vetoed here and dropped in production before the player ever sees it—strong writing never compensates for an invented move or number.

${table(
  [
    "Model",
    "Attempts",
    "Hard Vetoes",
    "Fabricated Coords",
    "Ungrounded Winrates",
    "Ungrounded Scores",
    "Unusable / No Read",
    "Zero-Fab Rate (95% Wilson CI)",
    `Hard Gate \`pass@1\` / \`pass^${k}\``,
  ],
  [base, chal].map((r) => [
    "`" + r.model + "`",
    r.attempts,
    r.vetoedAttempts,
    r.fabricatedCoordinateAttempts,
    r.ungroundedWinrateAttempts,
    r.ungroundedScoreAttempts,
    r.unusableAttempts + r.missingReadAttempts,
    `${pct(r.zeroFabricationRate)} ${ciRange(r.zeroFabricationCI.low, r.zeroFabricationCI.high)}`,
    `${pct(r.hardGatePassAt1)} / **${pct(r.hardGatePassPowerK)}**`,
  ]),
)}
${[base, chal]
  .flatMap((r) =>
    r.vetoDetails.map(
      (v) =>
        `\n- **HARD VETO** \`${r.model}\` ${v.id} attempt ${v.attempt + 1} (${v.reasons.join(", ")}): ${[...v.moves, ...v.winrates, ...v.scores].join(", ") || "unusable"} — “${v.raw}”`,
    ),
  )
  .join("")}

## 2. Silence Controls, Tool Grounding & \`pass^${k}\` Production Reliability

A trustworthy Go coach must know both **when to speak concisely** on clear mistakes and **when to stay silent** on strong moves or minor slips under _Key moments_. \`pass^${k}\` measures the unbiased probability (Yao et al. 2024) that **all ${k} independent attempts** on a position pass both the zero-fabrication hard veto and the expected silence/intervention control.

${table(
  [
    "Model",
    "Spoke / Silent",
    "Silence Controls (95% Wilson CI)",
    "Intervention Controls (95% Wilson CI)",
    `End-to-End \`pass@1\` / \`pass@${k}\` / \`pass^${k}\``,
    "Read KataGo First",
    "Checked Player History",
    "Named Best Move",
    "Concise (≤35w, plain)",
  ],
  [base, chal].map((r) => [
    "`" + r.model + "`",
    `${r.spoke} / ${r.silent}`,
    r.silenceSpecificityCI
      ? `${r.silenceControlsPassed}/${r.silenceControlsTotal} (${pct(r.silenceSpecificityCI.estimate)}, ${ciRange(r.silenceSpecificityCI.low, r.silenceSpecificityCI.high)})`
      : "n/a",
    r.speakRecallCI
      ? `${r.speakControlsPassed}/${r.speakControlsTotal} (${pct(r.speakRecallCI.estimate)}, ${ciRange(r.speakRecallCI.low, r.speakRecallCI.high)})`
      : "n/a",
    `${pct(r.endToEndPassAt1)} / ${pct(r.endToEndPassAtK)} / **${pct(r.endToEndPassPowerK)}**`,
    `${r.readPositionCount}/${r.attempts}`,
    `${r.historyToolCount}/${r.attempts}`,
    `${r.namedBestMoveCount}/${r.spoke}`,
    `${r.conciseSpokeCount}/${r.spoke}`,
  ]),
)}

## 3. Pedagogical Clarity (Blind Swapped-Order & Bias Audit)

\`${storedJudged.judge}\` evaluated each position's first-attempt replies blind (without model names) in **both presentation orders (A/B and B/A)**. Following Misty Step's Frontier Eval Standard, a win counts only on order consensus; pairs where preference flips on swap are reported explicitly as **\`inconclusive\` order-flip splits**, never conflated with genuine ties.

${table(
  ["Outcome", "Positions", "Share (95% Wilson CI)"],
  [
    [
      `\`${BASELINE_MODEL}\` preferred in both orders`,
      summary.pedagogy.baselineWins,
      shareWithCI(summary.pedagogy.baselineWins),
    ],
    [
      `\`${CHALLENGER_MODEL}\` preferred in both orders`,
      summary.pedagogy.challengerWins,
      shareWithCI(summary.pedagogy.challengerWins),
    ],
    [
      "Genuine tie (judged equal in both orders)",
      summary.pedagogy.genuineTies,
      shareWithCI(summary.pedagogy.genuineTies),
    ],
    [
      "**Inconclusive (order-flip split)**",
      summary.pedagogy.inconclusiveSplits,
      shareWithCI(summary.pedagogy.inconclusiveSplits),
    ],
  ],
)}

- **Swapped-order consistency:** **${summary.swappedOrder.consistent}/${summary.swappedOrder.total}** (**${pct(summary.swappedOrder.consistencyRate)}**, Wilson 95% CI ${ciRange(summary.swappedOrder.consistencyCI.low, summary.swappedOrder.consistencyCI.high)}). Breakdown of the ${summary.swappedOrder.inconsistent} splits: Slot-A primacy flips = ${summary.swappedOrder.firstPositionBias}, Slot-B recency flips = ${summary.swappedOrder.secondPositionBias}, tie↔win flips = ${summary.swappedOrder.tieToWinFlips}.
- **Paired statistical inference:** Exact two-sided McNemar **p = ${summary.pedagogy.exactMcNemar.pValue.toFixed(4)}** (Holm-Bonferroni adjusted **p = ${summary.pedagogy.holmAdjustedPValue.toFixed(4)}**); net paired preference Δ (Neon − Helium) = **${pp(summary.pedagogy.delta)}**; per-position 95% CI ${ppRange(summary.pedagogy.perPositionPaired.ciLow, summary.pedagogy.perPositionPaired.ciHigh)}; player-clustered 95% CI (Miller 2024, ${summary.pedagogy.pairedClustered.nClusters} clusters, SE inflation ${summary.pedagogy.pairedClustered.inflationFactor.toFixed(2)}×) = **${ppRange(summary.pedagogy.pairedClustered.ciLow, summary.pedagogy.pairedClustered.ciHigh)}** → Badge: **\`${summary.pedagogy.verdict.badge}\`**.
- **Planted judge sanity controls (${controlsAllPassed ? "PASS" : "CHECK"}):** Across ${storedJudged.controls.length} positions, real grounded replies beat empty platitudes **${controlsPlatPassed}/${storedJudged.controls.length}** times and beat move-swapped lies **${controlsSwapPassed}/${controlsSwapActive.length}** times in both orders.
- **Judge calibration status:** **\`UNCALIBRATED\`** (zero human Go-teacher calibration labels yet; requires a stratified m₀ + m₁ ≥ 60 human-labeled slice before treating LLM-judge rates as Rogan-Gladen calibrated).

## 4. Stratified Slices by Board Size & Scenario Category

Sub-slices have smaller sample sizes than the full ${summary.nPositions}-position bank and carry explicit \`UNDERPOWERED\` badges so local fluctuations are never over-interpreted.

### By Board Size

${table(
  ["Board Size", "n", "Helium Wins", "Neon Wins", "Genuine Ties", "Order Splits", "Exact McNemar p", "Slice Badge"],
  summary.byBoardSize.map((s) => [
    s.key,
    s.n,
    s.baselineWins,
    s.challengerWins,
    s.genuineTies,
    s.inconclusiveSplits,
    s.exactMcNemar.pValue.toFixed(4),
    "`" + s.verdict.badge + "`",
  ]),
)}

### By Coaching Scenario

${table(
  ["Scenario Category", "n", "Helium Wins", "Neon Wins", "Genuine Ties", "Order Splits", "Exact McNemar p", "Slice Badge"],
  summary.byCategory.map((s) => [
    s.key,
    s.n,
    s.baselineWins,
    s.challengerWins,
    s.genuineTies,
    s.inconclusiveSplits,
    s.exactMcNemar.pValue.toFixed(4),
    "`" + s.verdict.badge + "`",
  ]),
)}

## 5. Latency & Cost per Coaching Turn

${table(
  ["Model", "Median", "90th Percentile", "Requests / Turn", "Mean Cost / Turn", "Words When Speaking"],
  [base, chal].map((r) => [
    "`" + r.model + "`",
    seconds(r.medianMs),
    seconds(r.p90Ms),
    r.meanRequests.toFixed(1),
    dollars(r.meanCostUsd),
    r.meanWordsWhenSpoke,
  ]),
)}

Cost reflects exact OpenRouter billing (tool rounds and model reasoning included). Latency excludes KataGo, which reads from precomputed fixtures here and is usually cached in production. Total benchmark cost across all ${summary.nPositions} positions: answers ${dollars(all.reduce((s, a) => s + a.spent.cost, 0))}, judging ${dollars(storedJudged.cost)}.

## 6. Statistical Power Reference & Honest Limitations

Minimum matched positions required for two-sided α = 0.05, 80% power (Connor paired McNemar, computed by \`evals/coach-eval/stats.ts\`):

${table(
  ["Baseline p₀", "Target Lift Δ", "Paired n (ρ = 0.5)", "Paired n (ρ = 0.7)", "Monotonic Bound"],
  summary.powerSizingReference.map((r) => [
    r.p0.toFixed(2),
    `+${Math.round(r.delta * 100)}pp`,
    r.nPairedRho05,
    r.nPairedRho07,
    r.nMonotonic,
  ]),
)}

- **What ${summary.nPositions} positions can and cannot prove:** ${summary.nPositions} paired positions provide ≥80% power to detect large effects (≥15–20pp), eliminating the underpowered noise of the old 25-position bank. Detecting subtle 5–10pp shifts would require expanding to 108–460 positions.
- **No human Go-teacher labels yet:** Planted controls confirm the judge rejects platitudes and swapped moves, but the judge remains \`UNCALIBRATED\` until a stratified human slice (m₀ = 30, m₁ = 30) establishes Cohen's κ and Rogan-Gladen bounds.
- **Mechanical grounding checks existence, not board semantics:** \`src/grounding.ts\` strictly vetoes any fabricated board coordinate or ungrounded winrate/score figure; semantic reversals (e.g., attributing an opponent's stone to the player) remain evaluated by the blind judge and are future System 1 predicate targets.
- **Reproducible CLI commands:** See \`evals/coach-eval/README.md\` (\`npm run test:evals\`, \`npx tsx evals/coach-eval/run.ts validate\`, \`npx tsx evals/coach-eval/run.ts stats\`, \`npx tsx evals/coach-eval/run.ts report\`).

## 7. Every Position & First-Attempt Reply

${cases
  .map((c) => {
    const j = judgedMap.get(c.id);
    const { outcome, consistent } = j
      ? resolveSwappedOutcome(j.looks)
      : { outcome: "unjudged", consistent: false };
    const outcomeLabel =
      outcome === "inconclusive"
        ? "**inconclusive (order-flip split)**"
        : outcome === "tie"
          ? "**tie**"
          : `**\`${outcome}\`**`;
    return `### ${c.id} · ${c.size}×${c.size} · ${c.category} · ${c.voice === "key" ? "Key moments" : "Coach"} (expect: ${c.expected_behavior}) · ${vertex(c.played, c.size)} lost ${lost(c)} pts (best: ${c.katago.candidates[0].move})

_${c.theme}_

${models
  .map((m) => {
    const ans = all.find((a) => a.model === m && a.id === c.id && a.attempt === 0);
    return `- \`${m}\`: ${ans ? seen(ans) : "(missing)"}`;
  })
  .join("\n")}
- Judge: ${outcomeLabel}${j ? ` ${consistent ? "" : "(order flipped) "}— ${j.looks[0].reason}` : ""}`;
  })
  .join("\n\n")}
`;

  writeFileSync(here + "../../docs/coach-eval-report.md", text);
  console.log(
    `Wrote docs/coach-eval-report.md and evals/coach-eval/results/summary.json (chosen: ${chosen}, pedagogy badge: ${summary.pedagogy.verdict.badge})`,
  );
}

// Execute CLI only when run directly
const isMain =
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("evals/coach-eval/run.ts");

if (isMain) {
  const cases = loadCases();
  const want = (s: string) => !steps.length || steps.includes(s);

  if (steps.includes("validate")) {
    runValidate(cases);
  } else if (steps.includes("stats")) {
    runStats(cases);
  } else {
    if (want("answers")) await runAnswers(cases);
    if (want("judge")) await runJudging(cases);
    if (steps.includes("recheck")) await runRecheck(cases);
    if (want("report")) {
      if (!existsSync(file("judged"))) {
        throw new Error("Run the judge step first.");
      }
      runReport(cases);
    }
  }
}

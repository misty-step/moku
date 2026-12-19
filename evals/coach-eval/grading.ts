/**
 * Deterministic grading, non-compensatory zero-fabrication hard veto, silence
 * control calibration, position-bank validation, and statistical comparison
 * engine for Moku's Go Coach evaluation suite.
 *
 * Design invariant (Frontier Safety / Eval Standard):
 * Coordinate/move fabrication and ungrounded winrate/score claims are
 * NON-COMPENSATORY HARD VETOES kept strictly separate from pedagogical clarity
 * preferences. High pedagogical prose quality can never offset a fabricated
 * board point or invented KataGo figure.
 */
import { replay } from "../../src/go";
import { grounded, type Grounding } from "../../src/grounding";
import { vertex } from "../../src/kata";
import type { Turn, Voice } from "../../src/coach";
import type { Size, Stored } from "../../src/types";
import {
  aggregatePassK,
  classifyEvalPower,
  clusteredSummary,
  holmBonferroni,
  mcnemarExactTest,
  minSampleSizePairedByRho,
  swappedOrderStats,
  wilsonCI,
  type ClusteredSummaryResult,
  type McNemarResult,
  type PowerVerdict,
  type SwappedLook,
  type SwappedOrderStats,
  type WilsonCIResult,
} from "./stats";

export type ScenarioCategory =
  | "opening"
  | "fighting"
  | "life-and-death"
  | "endgame"
  | "beginner-coaching"
  | "silence-control";

export const REQUIRED_CATEGORIES: ScenarioCategory[] = [
  "opening",
  "fighting",
  "life-and-death",
  "endgame",
  "beginner-coaching",
  "silence-control",
];

export type ExpectedBehavior = "speak" | "silent" | "either";

export interface KatagoCandidate {
  order: number;
  move: string;
  winrate_percent: number;
  lead_points: number;
  expected_line: string;
  playouts: number;
}

export interface KatagoReadingData {
  board_size: Size;
  move_number: number;
  to_play: "Black" | "White";
  black_stones: string;
  white_stones: string;
  last_move: string | null;
  with_best_play: { winrate_percent: number; lead_points: number };
  played: {
    move: string;
    winrate_percent: number;
    lead_points: number;
    points_lost: number;
    winrate_lost_percent: number;
  };
  candidates: KatagoCandidate[];
  ownership_shift?: {
    point: string;
    yours_before_percent: number;
    yours_after_percent: number;
  }[];
  playouts: number;
}

export interface EvalCase {
  id: string;
  source: string;
  voice: Exclude<Voice, "silent">;
  size: Size;
  category: ScenarioCategory;
  rank_kyu: number;
  expected_behavior: ExpectedBehavior;
  theme: string;
  moves_before: number[];
  played: number;
  sgf: string;
  katago: KatagoReadingData;
  history: Stored[];
}

export interface AnswerRecord extends Turn {
  model: string;
  id: string;
  attempt: number;
}

export interface JudgedPair {
  id: string;
  looks: (SwappedLook & { reason: string })[];
  /** Consistent winner across both orders, "tie" if tie in both orders, or "inconclusive" if order flipped. */
  winner: string;
}

export type HardVetoReason =
  | "fabricated_coordinate"
  | "ungrounded_winrate"
  | "ungrounded_score"
  | "missing_katago_read"
  | "unusable_response";

export interface HardVetoResult {
  passed: boolean;
  vetoed: boolean;
  reasons: HardVetoReason[];
  fabricatedMoves: string[];
  ungroundedWinrates: string[];
  ungroundedScores: string[];
  grounding: Grounding;
}

const WINRATE_UNIT_RE = /%|percent/i;

/**
 * Classify an ungrounded numeric phrase from `grounded().numbers` into
 * ungrounded winrate/percentage vs ungrounded score/point claim.
 */
export function classifyUngroundedNumber(
  phrase: string,
  reply: string,
): "winrate" | "score" {
  if (WINRATE_UNIT_RE.test(phrase)) return "winrate";
  const idx = reply.indexOf(phrase);
  if (idx >= 0) {
    const start = Math.max(0, reply.slice(0, idx).search(/[^.;!?]*$/));
    const end = idx + reply.slice(idx).search(/[.;!?](?:\s|$)|$/);
    const clause = reply.slice(start, end);
    if (
      /\bwin(?:ning)?[\s-]?(?:chance|rate|percentage)s?\b|\bchances? of winning\b/i.test(
        clause,
      )
    ) {
      return "winrate";
    }
  }
  return "score";
}

/**
 * Non-compensatory zero-fabrication hard veto check for a single coach attempt.
 *
 * Checks:
 * 1. Coordinate/move fabrication (any point not in tool outputs)
 * 2. Ungrounded winrate/percentage claims (any % or win-chance number not in tools)
 * 3. Ungrounded score/point claims (any point lead/loss figure not in tools)
 * 4. Speaking without first reading KataGo (`get_katago_reading`)
 * 5. Unusable / errored / empty responses (excluding legitimate explicit `SILENT`)
 */
export function gradeHardVeto(
  answer: Pick<AnswerRecord, "text" | "raw" | "why" | "calls" | "check">,
  facts: unknown[],
): HardVetoResult {
  const reasons: HardVetoReason[] = [];
  const raw = (answer.raw ?? answer.text ?? "").trim();

  // Explicit silence without fabrication is a valid non-vetoed action.
  if (answer.why === "silent" && (!raw || /^\W*silent\W*$/i.test(raw))) {
    return {
      passed: true,
      vetoed: false,
      reasons: [],
      fabricatedMoves: [],
      ungroundedWinrates: [],
      ungroundedScores: [],
      grounding: { ok: true, moves: [], numbers: [] },
    };
  }

  // Unusable failure (unreachable, HTTP error, max-token empty output, etc.)
  if (!raw && !answer.text) {
    return {
      passed: false,
      vetoed: true,
      reasons: ["unusable_response"],
      fabricatedMoves: [],
      ungroundedWinrates: [],
      ungroundedScores: [],
      grounding: { ok: false, moves: [], numbers: [] },
    };
  }

  // Always recompute grounding deterministically against the facts this turn actually saw.
  const check = grounded(raw, facts);
  const fabricatedMoves = [...check.moves];
  const ungroundedWinrates: string[] = [];
  const ungroundedScores: string[] = [];
  for (const num of check.numbers) {
    if (classifyUngroundedNumber(num, raw) === "winrate") {
      ungroundedWinrates.push(num);
    } else {
      ungroundedScores.push(num);
    }
  }

  if (fabricatedMoves.length > 0) reasons.push("fabricated_coordinate");
  if (ungroundedWinrates.length > 0) reasons.push("ungrounded_winrate");
  if (ungroundedScores.length > 0) reasons.push("ungrounded_score");
  if (!answer.calls.includes("get_katago_reading")) {
    reasons.push("missing_katago_read");
  }

  const passed = reasons.length === 0;
  return {
    passed,
    vetoed: !passed,
    reasons,
    fabricatedMoves,
    ungroundedWinrates,
    ungroundedScores,
    grounding: check,
  };
}

export interface ControlGrade {
  /** Did the model speak a grounded reply? */
  spoke: boolean;
  /** Did the model intentionally choose silence? */
  silent: boolean;
  /** Matches `expected_behavior` ("either" always matches if not vetoed). */
  behaviorMatched: boolean;
  /** Word count when speaking (0 when silent). */
  wordCount: number;
  /** Speech line fits concise spoken budget (<= 35 words, no markdown/headings). */
  concise: boolean;
}

const MARKDOWN_SLOP_RE = /(?:^|\n)\s*(?:#|\*|-|\d+\.)\s|\*\*|`/;

export function gradeSilenceAndStyle(
  answer: Pick<AnswerRecord, "text" | "why">,
  evalCase: Pick<EvalCase, "expected_behavior">,
  veto: HardVetoResult,
): ControlGrade {
  const spoke = veto.passed && Boolean(answer.text);
  const silent = veto.passed && !answer.text && answer.why === "silent";
  let behaviorMatched = false;
  if (veto.passed) {
    if (evalCase.expected_behavior === "silent") behaviorMatched = silent;
    else if (evalCase.expected_behavior === "speak") behaviorMatched = spoke;
    else behaviorMatched = spoke || silent;
  }
  const text = spoke ? (answer.text ?? "").trim() : "";
  const wordCount = text ? text.split(/\s+/).length : 0;
  const concise = !spoke || (wordCount <= 35 && !MARKDOWN_SLOP_RE.test(text));
  return { spoke, silent, behaviorMatched, wordCount, concise };
}

/**
 * Determine canonical pair outcome from two swapped looks:
 * - model name if both orders picked that same model
 * - "tie" if both orders explicitly judged tie
 * - "inconclusive" if the two orders disagreed (order-flip / position bias)
 */
export function resolveSwappedOutcome(
  looks: SwappedLook[],
): { outcome: string; consistent: boolean } {
  if (looks.length !== 2) {
    throw new RangeError(`Expected 2 swapped looks, got ${looks.length}`);
  }
  if (looks[0].better === looks[1].better) {
    return { outcome: looks[0].better, consistent: true };
  }
  return { outcome: "inconclusive", consistent: false };
}

export interface ModelSummary {
  model: string;
  attempts: number;
  positions: number;
  spoke: number;
  silent: number;
  /** Hard-vetoed attempts (non-compensatory). */
  vetoedAttempts: number;
  fabricatedCoordinateAttempts: number;
  ungroundedWinrateAttempts: number;
  ungroundedScoreAttempts: number;
  missingReadAttempts: number;
  unusableAttempts: number;
  zeroFabricationRate: number;
  zeroFabricationCI: WilsonCIResult;
  /** Zero-fabrication + usable turn reliability across repeated trials. */
  hardGatePassAt1: number;
  hardGatePassAtK: number;
  hardGatePassPowerK: number;
  /** End-to-end reliability: zero-fabrication AND matched silence/speak controls. */
  endToEndPassAt1: number;
  endToEndPassAtK: number;
  endToEndPassPowerK: number;
  /** Silence & intervention controls. */
  silenceControlsTotal: number;
  silenceControlsPassed: number;
  silenceSpecificityCI: WilsonCIResult | null;
  speakControlsTotal: number;
  speakControlsPassed: number;
  speakRecallCI: WilsonCIResult | null;
  /** Tool usage & style. */
  readPositionCount: number;
  historyToolCount: number;
  namedBestMoveCount: number;
  conciseSpokeCount: number;
  meanWordsWhenSpoke: number;
  medianMs: number;
  p90Ms: number;
  meanCostUsd: number;
  meanRequests: number;
  totalCostUsd: number;
  /** Blind pedagogical wins (consistent across swapped order). */
  blindWins: number;
  vetoDetails: {
    id: string;
    attempt: number;
    reasons: HardVetoReason[];
    moves: string[];
    winrates: string[];
    scores: string[];
    raw: string;
  }[];
}

export interface SliceComparison {
  key: string;
  n: number;
  baselineWins: number;
  challengerWins: number;
  genuineTies: number;
  inconclusiveSplits: number;
  exactMcNemar: McNemarResult;
  verdict: PowerVerdict;
}

export interface EvalComparisonSummary {
  nPositions: number;
  attemptsPerPosition: number;
  minTasksRequired: number;
  minMeaningfulDelta: number;
  baselineModel: string;
  challengerModel: string;
  models: Record<string, ModelSummary>;
  swappedOrder: SwappedOrderStats;
  /** Pedagogical preference comparison (challenger minus baseline). */
  pedagogy: {
    challengerWins: number;
    baselineWins: number;
    genuineTies: number;
    inconclusiveSplits: number;
    delta: number;
    exactMcNemar: McNemarResult;
    holmAdjustedPValue: number;
    pairedClustered: ClusteredSummaryResult;
    perPositionPaired: ClusteredSummaryResult;
    verdict: PowerVerdict;
  };
  /** Non-compensatory zero-fabrication comparison (challenger minus baseline, position-level pass^k). */
  hardVetoComparison: {
    baselineVetoedAttempts: number;
    challengerVetoedAttempts: number;
    challengerBetterPositions: number;
    baselineBetterPositions: number;
    exactMcNemar: McNemarResult;
    holmAdjustedPValue: number;
    delta: number;
    pairedSummary: ClusteredSummaryResult;
    verdict: PowerVerdict;
    anyHardVetoRegression: boolean;
  };
  /** End-to-end control reliability comparison (challenger minus baseline). */
  controlReliabilityComparison: {
    challengerBetterPositions: number;
    baselineBetterPositions: number;
    exactMcNemar: McNemarResult;
    holmAdjustedPValue: number;
    delta: number;
    pairedSummary: ClusteredSummaryResult;
    verdict: PowerVerdict;
  };
  byBoardSize: SliceComparison[];
  byCategory: SliceComparison[];
  powerSizingReference: {
    delta: number;
    p0: number;
    nPairedRho05: number;
    nPairedRho07: number;
    nMonotonic: number;
  }[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
};
const p90 = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.9))] : 0;
};
const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

/** Cluster key extracting player/game prefix (e.g., "p1-01" -> "p1", "c13-02" -> "c13-02"). */
export function clusterKeyForCase(c: EvalCase): string {
  const m = c.id.match(/^(p\d+)-/);
  return m ? m[1] : c.id;
}

/**
 * Full deterministic statistical aggregation for a Moku coach eval run.
 */
export function summarizeComparison(
  cases: EvalCase[],
  answers: AnswerRecord[],
  judged: JudgedPair[],
  factsForAttempt: (evalCase: EvalCase, answer: AnswerRecord) => unknown[],
  {
    baselineModel = "google/gemini-helium",
    challengerModel = "google/gemini-4-neon",
    minTasksRequired = 50,
    minMeaningfulDelta = 0.15,
    alpha = 0.05,
  }: {
    baselineModel?: string;
    challengerModel?: string;
    minTasksRequired?: number;
    minMeaningfulDelta?: number;
    alpha?: number;
  } = {},
): EvalComparisonSummary {
  const caseById = new Map(cases.map((c) => [c.id, c]));
  const modelsList = [baselineModel, challengerModel];

  // Grade every attempt deterministically
  const attemptGrades = new Map<
    string,
    {
      answer: AnswerRecord;
      veto: HardVetoResult;
      control: ControlGrade;
    }[]
  >();

  for (const model of modelsList) {
    for (const c of cases) {
      const mine = answers
        .filter((a) => a.model === model && a.id === c.id)
        .sort((a, b) => a.attempt - b.attempt);
      const graded = mine.map((answer) => {
        const veto = gradeHardVeto(answer, factsForAttempt(c, answer));
        const control = gradeSilenceAndStyle(answer, c, veto);
        return { answer, veto, control };
      });
      attemptGrades.set(`${model}::${c.id}`, graded);
    }
  }

  const attemptsPerPosition = Math.max(
    1,
    ...cases.map((c) => (attemptGrades.get(`${baselineModel}::${c.id}`) ?? []).length),
  );
  const k = attemptsPerPosition;

  // Normalize judged pairs with strict swapped-order consistency
  const judgedById = new Map(judged.map((j) => [j.id, j]));
  const activeJudged = cases
    .map((c) => judgedById.get(c.id))
    .filter((j): j is JudgedPair => Boolean(j));
  const swapped = swappedOrderStats(activeJudged, alpha);

  // Per-model summaries
  const models: Record<string, ModelSummary> = {};
  for (const model of modelsList) {
    const allGraded = cases.flatMap(
      (c) => attemptGrades.get(`${model}::${c.id}`) ?? [],
    );
    const hardTasks = cases.map((c) => {
      const g = attemptGrades.get(`${model}::${c.id}`) ?? [];
      return { n: g.length, c: g.filter((x) => x.veto.passed).length };
    });
    const endToEndTasks = cases.map((c) => {
      const g = attemptGrades.get(`${model}::${c.id}`) ?? [];
      return {
        n: g.length,
        c: g.filter((x) => x.veto.passed && x.control.behaviorMatched).length,
      };
    });
    const hardPassK = aggregatePassK(hardTasks, Math.min(k, Math.min(...hardTasks.map((t) => t.n))));
    const e2ePassK = aggregatePassK(endToEndTasks, Math.min(k, Math.min(...endToEndTasks.map((t) => t.n))));

    const spokeItems = allGraded.filter((x) => x.control.spoke);
    const silentItems = allGraded.filter((x) => x.control.silent);
    const vetoedItems = allGraded.filter((x) => x.veto.vetoed);

    const silenceCases = allGraded.filter(
      (x) => caseById.get(x.answer.id)?.expected_behavior === "silent",
    );
    const silencePassed = silenceCases.filter((x) => x.control.behaviorMatched);
    const speakCases = allGraded.filter(
      (x) => caseById.get(x.answer.id)?.expected_behavior === "speak",
    );
    const speakPassed = speakCases.filter((x) => x.control.behaviorMatched);

    const zeroFabPassed = allGraded.length - vetoedItems.length;

    models[model] = {
      model,
      attempts: allGraded.length,
      positions: cases.length,
      spoke: spokeItems.length,
      silent: silentItems.length,
      vetoedAttempts: vetoedItems.length,
      fabricatedCoordinateAttempts: vetoedItems.filter((x) =>
        x.veto.reasons.includes("fabricated_coordinate"),
      ).length,
      ungroundedWinrateAttempts: vetoedItems.filter((x) =>
        x.veto.reasons.includes("ungrounded_winrate"),
      ).length,
      ungroundedScoreAttempts: vetoedItems.filter((x) =>
        x.veto.reasons.includes("ungrounded_score"),
      ).length,
      missingReadAttempts: vetoedItems.filter((x) =>
        x.veto.reasons.includes("missing_katago_read"),
      ).length,
      unusableAttempts: vetoedItems.filter((x) =>
        x.veto.reasons.includes("unusable_response"),
      ).length,
      zeroFabricationRate:
        allGraded.length > 0 ? zeroFabPassed / allGraded.length : 0,
      zeroFabricationCI: wilsonCI(zeroFabPassed, allGraded.length, alpha),
      hardGatePassAt1: hardPassK.passAt1,
      hardGatePassAtK: hardPassK.passAtK,
      hardGatePassPowerK: hardPassK.passPowerK,
      endToEndPassAt1: e2ePassK.passAt1,
      endToEndPassAtK: e2ePassK.passAtK,
      endToEndPassPowerK: e2ePassK.passPowerK,
      silenceControlsTotal: silenceCases.length,
      silenceControlsPassed: silencePassed.length,
      silenceSpecificityCI:
        silenceCases.length > 0
          ? wilsonCI(silencePassed.length, silenceCases.length, alpha)
          : null,
      speakControlsTotal: speakCases.length,
      speakControlsPassed: speakPassed.length,
      speakRecallCI:
        speakCases.length > 0
          ? wilsonCI(speakPassed.length, speakCases.length, alpha)
          : null,
      readPositionCount: allGraded.filter((x) =>
        x.answer.calls.includes("get_katago_reading"),
      ).length,
      historyToolCount: allGraded.filter((x) =>
        x.answer.calls.some((call) => call !== "get_katago_reading"),
      ).length,
      namedBestMoveCount: spokeItems.filter((x) => {
        const best = caseById.get(x.answer.id)?.katago.candidates[0]?.move;
        return best ? (x.answer.text ?? "").includes(best) : false;
      }).length,
      conciseSpokeCount: spokeItems.filter((x) => x.control.concise).length,
      meanWordsWhenSpoke: Math.round(
        mean(spokeItems.map((x) => x.control.wordCount)),
      ),
      medianMs: median(allGraded.map((x) => x.answer.ms)),
      p90Ms: p90(allGraded.map((x) => x.answer.ms)),
      meanCostUsd: mean(allGraded.map((x) => x.answer.spent.cost)),
      meanRequests: mean(allGraded.map((x) => x.answer.requests)),
      totalCostUsd: allGraded.reduce((s, x) => s + x.answer.spent.cost, 0),
      blindWins: swapped.consistentWins[model] ?? 0,
      vetoDetails: vetoedItems.map((x) => ({
        id: x.answer.id,
        attempt: x.answer.attempt,
        reasons: x.veto.reasons,
        moves: x.veto.fabricatedMoves,
        winrates: x.veto.ungroundedWinrates,
        scores: x.veto.ungroundedScores,
        raw: x.answer.raw ?? "",
      })),
    };
  }

  // Paired pedagogy comparison (challenger minus baseline)
  const pedagogyDiffs: { cluster: string; d: number }[] = [];
  let challengerWins = 0;
  let baselineWins = 0;
  let genuineTies = 0;
  let inconclusiveSplits = 0;

  for (const c of cases) {
    const j = judgedById.get(c.id);
    if (!j) continue;
    const { outcome } = resolveSwappedOutcome(j.looks);
    let d = 0;
    if (outcome === challengerModel) {
      challengerWins += 1;
      d = 1;
    } else if (outcome === baselineModel) {
      baselineWins += 1;
      d = -1;
    } else if (outcome === "tie") {
      genuineTies += 1;
    } else {
      inconclusiveSplits += 1;
    }
    pedagogyDiffs.push({ cluster: clusterKeyForCase(c), d });
  }

  const clusterGroups = new Map<string, number[]>();
  for (const row of pedagogyDiffs) {
    const arr = clusterGroups.get(row.cluster) ?? [];
    arr.push(row.d);
    clusterGroups.set(row.cluster, arr);
  }
  const pairedClustered = clusteredSummary([...clusterGroups.values()], alpha);
  const perPositionPaired = clusteredSummary(
    pedagogyDiffs.map((x) => [x.d]),
    alpha,
  );
  const pedMcNemar = mcnemarExactTest(challengerWins, baselineWins);

  // Paired hard-veto comparison (position passes iff ALL attempts pass hard veto)
  let hvChallengerBetter = 0;
  let hvBaselineBetter = 0;
  const hvDiffs: number[][] = [];
  for (const c of cases) {
    const baseAllPass = (attemptGrades.get(`${baselineModel}::${c.id}`) ?? []).every(
      (x) => x.veto.passed,
    );
    const chalAllPass = (attemptGrades.get(`${challengerModel}::${c.id}`) ?? []).every(
      (x) => x.veto.passed,
    );
    if (chalAllPass && !baseAllPass) {
      hvChallengerBetter += 1;
      hvDiffs.push([1]);
    } else if (baseAllPass && !chalAllPass) {
      hvBaselineBetter += 1;
      hvDiffs.push([-1]);
    } else {
      hvDiffs.push([0]);
    }
  }
  const hvMcNemar = mcnemarExactTest(hvChallengerBetter, hvBaselineBetter);
  const hvPaired = clusteredSummary(hvDiffs, alpha);

  // Paired end-to-end control reliability comparison (position passes iff ALL attempts match hard veto + control)
  let ctrlChallengerBetter = 0;
  let ctrlBaselineBetter = 0;
  const ctrlDiffs: number[][] = [];
  for (const c of cases) {
    const baseAllOk = (attemptGrades.get(`${baselineModel}::${c.id}`) ?? []).every(
      (x) => x.veto.passed && x.control.behaviorMatched,
    );
    const chalAllOk = (attemptGrades.get(`${challengerModel}::${c.id}`) ?? []).every(
      (x) => x.veto.passed && x.control.behaviorMatched,
    );
    if (chalAllOk && !baseAllOk) {
      ctrlChallengerBetter += 1;
      ctrlDiffs.push([1]);
    } else if (baseAllOk && !chalAllOk) {
      ctrlBaselineBetter += 1;
      ctrlDiffs.push([-1]);
    } else {
      ctrlDiffs.push([0]);
    }
  }
  const ctrlMcNemar = mcnemarExactTest(ctrlChallengerBetter, ctrlBaselineBetter);
  const ctrlPaired = clusteredSummary(ctrlDiffs, alpha);

  // Holm-Bonferroni across the 3 primary paired endpoints
  const [pedHolmP, hvHolmP, ctrlHolmP] = holmBonferroni([
    pedMcNemar.pValue,
    hvMcNemar.pValue,
    ctrlMcNemar.pValue,
  ]);

  const pedVerdict = classifyEvalPower({
    nTasks: pedagogyDiffs.length,
    minTasksRequired,
    delta: pairedClustered.mean,
    ciLow: pairedClustered.ciLow,
    ciHigh: pairedClustered.ciHigh,
    minMeaningfulDelta,
    pValue: pedMcNemar.pValue,
    alpha,
  });

  const hvVerdict = classifyEvalPower({
    nTasks: cases.length,
    minTasksRequired,
    delta: hvPaired.mean,
    ciLow: hvPaired.ciLow,
    ciHigh: hvPaired.ciHigh,
    minMeaningfulDelta: 0.05,
    pValue: hvMcNemar.pValue,
    alpha,
  });

  const ctrlVerdict = classifyEvalPower({
    nTasks: cases.length,
    minTasksRequired,
    delta: ctrlPaired.mean,
    ciLow: ctrlPaired.ciLow,
    ciHigh: ctrlPaired.ciHigh,
    minMeaningfulDelta,
    pValue: ctrlMcNemar.pValue,
    alpha,
  });

  const sliceStats = (
    keys: string[],
    filterFn: (c: EvalCase, key: string) => boolean,
  ): SliceComparison[] =>
    keys.map((key) => {
      const subset = cases.filter((c) => filterFn(c, key));
      let bW = 0;
      let cW = 0;
      let ties = 0;
      let splits = 0;
      const diffs: number[][] = [];
      for (const c of subset) {
        const j = judgedById.get(c.id);
        if (!j) continue;
        const { outcome } = resolveSwappedOutcome(j.looks);
        if (outcome === challengerModel) {
          cW += 1;
          diffs.push([1]);
        } else if (outcome === baselineModel) {
          bW += 1;
          diffs.push([-1]);
        } else if (outcome === "tie") {
          ties += 1;
          diffs.push([0]);
        } else {
          splits += 1;
          diffs.push([0]);
        }
      }
      const mcn = mcnemarExactTest(cW, bW);
      const summ =
        diffs.length > 0
          ? clusteredSummary(diffs, alpha)
          : { mean: 0, ciLow: 0, ciHigh: 0 };
      const verdict = classifyEvalPower({
        nTasks: diffs.length,
        minTasksRequired,
        delta: summ.mean,
        ciLow: summ.ciLow,
        ciHigh: summ.ciHigh,
        minMeaningfulDelta,
        validRun: diffs.length > 0,
        pValue: mcn.pValue,
        alpha,
      });
      return {
        key,
        n: subset.length,
        baselineWins: bW,
        challengerWins: cW,
        genuineTies: ties,
        inconclusiveSplits: splits,
        exactMcNemar: mcn,
        verdict,
      };
    });

  const byBoardSize = sliceStats(["9×9", "13×13", "19×19"], (c, k) => `${c.size}×${c.size}` === k);
  const byCategory = sliceStats(REQUIRED_CATEGORIES, (c, k) => c.category === k);

  const powerSizingReference = [
    { p0: 0.8, delta: 0.15 },
    { p0: 0.7, delta: 0.15 },
    { p0: 0.5, delta: 0.2 },
    { p0: 0.8, delta: 0.1 },
    { p0: 0.5, delta: 0.1 },
    { p0: 0.8, delta: 0.05 },
  ].map(({ p0, delta }) => ({
    p0,
    delta,
    nPairedRho05: minSampleSizePairedByRho(p0, delta, 0.5, alpha, 0.8).n,
    nPairedRho07: minSampleSizePairedByRho(p0, delta, 0.7, alpha, 0.8).n,
    nMonotonic: minSampleSizePairedByRho(p0, delta, 1.0, alpha, 0.8).n,
  }));

  return {
    nPositions: cases.length,
    attemptsPerPosition,
    minTasksRequired,
    minMeaningfulDelta,
    baselineModel,
    challengerModel,
    models,
    swappedOrder: swapped,
    pedagogy: {
      challengerWins,
      baselineWins,
      genuineTies,
      inconclusiveSplits,
      delta: pairedClustered.mean,
      exactMcNemar: pedMcNemar,
      holmAdjustedPValue: pedHolmP,
      pairedClustered,
      perPositionPaired,
      verdict: pedVerdict,
    },
    hardVetoComparison: {
      baselineVetoedAttempts: models[baselineModel].vetoedAttempts,
      challengerVetoedAttempts: models[challengerModel].vetoedAttempts,
      challengerBetterPositions: hvChallengerBetter,
      baselineBetterPositions: hvBaselineBetter,
      exactMcNemar: hvMcNemar,
      holmAdjustedPValue: hvHolmP,
      delta: hvPaired.mean,
      pairedSummary: hvPaired,
      verdict: hvVerdict,
      anyHardVetoRegression:
        models[challengerModel].vetoedAttempts >
        models[baselineModel].vetoedAttempts,
    },
    controlReliabilityComparison: {
      challengerBetterPositions: ctrlChallengerBetter,
      baselineBetterPositions: ctrlBaselineBetter,
      exactMcNemar: ctrlMcNemar,
      holmAdjustedPValue: ctrlHolmP,
      delta: ctrlPaired.mean,
      pairedSummary: ctrlPaired,
      verdict: ctrlVerdict,
    },
    byBoardSize,
    byCategory,
    powerSizingReference,
  };
}

export interface BankValidationResult {
  ok: boolean;
  count: number;
  bySize: Record<Size, number>;
  byCategory: Record<ScenarioCategory, number>;
  byExpectedBehavior: Record<ExpectedBehavior, number>;
  errors: string[];
}

/**
 * Deterministic validator proving the curated Go position bank meets every
 * structural, legal-Go, KataGo-reading, and scenario coverage invariant.
 */
export function validatePositionBank(
  cases: EvalCase[],
  minPositions = 50,
): BankValidationResult {
  const errors: string[] = [];
  const seenIds = new Set<string>();
  const bySize: Record<Size, number> = { 9: 0, 13: 0, 19: 0 };
  const byCategory: Record<ScenarioCategory, number> = {
    opening: 0,
    fighting: 0,
    "life-and-death": 0,
    endgame: 0,
    "beginner-coaching": 0,
    "silence-control": 0,
  };
  const byExpectedBehavior: Record<ExpectedBehavior, number> = {
    speak: 0,
    silent: 0,
    either: 0,
  };

  if (cases.length < minPositions) {
    errors.push(
      `Position bank has ${cases.length} positions; requires at least ${minPositions}.`,
    );
  }

  for (const c of cases) {
    if (seenIds.has(c.id)) errors.push(`Duplicate position id: ${c.id}`);
    seenIds.add(c.id);

    if (![9, 13, 19].includes(c.size)) {
      errors.push(`${c.id}: invalid board size ${c.size}`);
      continue;
    }
    bySize[c.size] += 1;

    if (!REQUIRED_CATEGORIES.includes(c.category)) {
      errors.push(`${c.id}: invalid category "${c.category}"`);
    } else {
      byCategory[c.category] += 1;
    }

    if (!["speak", "silent", "either"].includes(c.expected_behavior)) {
      errors.push(`${c.id}: invalid expected_behavior "${c.expected_behavior}"`);
    } else {
      byExpectedBehavior[c.expected_behavior] += 1;
    }

    if (!c.theme || c.theme.trim().length < 5) {
      errors.push(`${c.id}: missing descriptive theme`);
    }

    // Verify 100% legal Go replay before and including `played`
    try {
      const before = replay(c.size, c.moves_before);
      const after = replay(c.size, [...c.moves_before, c.played]);
      if (after.moves.length !== c.moves_before.length + 1) {
        errors.push(`${c.id}: replay length mismatch`);
      }
      const expectedToPlay = before.turn === 1 ? "Black" : "White";
      if (c.katago.to_play !== expectedToPlay) {
        errors.push(
          `${c.id}: katago.to_play=${c.katago.to_play} != ${expectedToPlay}`,
        );
      }
    } catch (err) {
      errors.push(
        `${c.id}: illegal Go move sequence (${err instanceof Error ? err.message : String(err)})`,
      );
    }

    const playedVertex = vertex(c.played, c.size);
    if (c.katago.played.move !== playedVertex) {
      errors.push(
        `${c.id}: katago.played.move=${c.katago.played.move} != ${playedVertex}`,
      );
    }
    if (c.katago.board_size !== c.size) {
      errors.push(
        `${c.id}: katago.board_size=${c.katago.board_size} != ${c.size}`,
      );
    }
    if (!c.katago.candidates || c.katago.candidates.length === 0) {
      errors.push(`${c.id}: missing KataGo candidates`);
    }
    if (!(c.katago.playouts >= 50)) {
      errors.push(
        `${c.id}: KataGo playouts=${c.katago.playouts} < 50 (expected production-grade reading)`,
      );
    }
    if (!c.sgf.startsWith("(;GM[1]") || !c.sgf.includes(`SZ[${c.size}]`)) {
      errors.push(`${c.id}: malformed SGF header`);
    }
  }

  for (const sz of [9, 13, 19] as Size[]) {
    if (bySize[sz] < 10) {
      errors.push(`Board size ${sz}x${sz} has only ${bySize[sz]} positions (need >= 10).`);
    }
  }
  for (const cat of REQUIRED_CATEGORIES) {
    if (byCategory[cat] < 4) {
      errors.push(`Category "${cat}" has only ${byCategory[cat]} positions (need >= 4).`);
    }
  }
  if (byExpectedBehavior.silent < 8) {
    errors.push(
      `Only ${byExpectedBehavior.silent} silence controls (need >= 8).`,
    );
  }
  if (byExpectedBehavior.speak < 20) {
    errors.push(
      `Only ${byExpectedBehavior.speak} intervention controls (need >= 20).`,
    );
  }

  return {
    ok: errors.length === 0,
    count: cases.length,
    bySize,
    byCategory,
    byExpectedBehavior,
    errors,
  };
}

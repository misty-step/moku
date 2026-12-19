/**
 * Deterministic grading, non-compensatory zero-fabrication hard veto, silence
 * control calibration, position-bank validation, and statistical comparison
 * engine for Moku's Go Coach evaluation suite.
 *
 * Design invariants (Frontier Safety / Eval Standard):
 * 1. Coordinate/move fabrication, ungrounded winrate/score claims, and speaking
 *    without reading KataGo are NON-COMPENSATORY HARD VETOES kept strictly
 *    separate from pedagogical clarity preferences AND from transport/network
 *    availability errors (so timeouts are never misreported as fabrications).
 * 2. Every non-inferiority margin is explicit and tight (±5pp for grounding and
 *    reliability gates; ±10pp for blind preference), never inflating small-n CIs.
 * 3. Four-way blind pairwise preference power is computed from its actual
 *    observed discordant rate and clustering design effect (DEFF), never
 *    borrowing binary pass-rate sizing.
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
  minSampleSizePairedPreference,
  minimumDetectableEffect,
  pairedDifferenceWilsonCI,
  swappedOrderStats,
  wilsonCI,
  type ClusteredSummaryResult,
  type McNemarResult,
  type PairedDifferenceWilsonCI,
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

export type FabricationReason =
  | "fabricated_coordinate"
  | "ungrounded_winrate"
  | "ungrounded_score"
  | "missing_katago_read";

export type HardVetoReason = FabricationReason | "unusable_response";

export interface HardVetoResult {
  /** True iff BOTH zero-fabrication passed AND a usable response (speech or SILENT) arrived. */
  passed: boolean;
  /** True iff any failure (fabrication OR transport error) occurred. */
  vetoed: boolean;
  /** Strictly true ONLY for fabrication/grounding violations (never empty HTTP timeouts). */
  fabricationVetoed: boolean;
  /** True iff the model call failed/timed out returning no usable response at all. */
  transportFailed: boolean;
  reasons: HardVetoReason[];
  fabricationReasons: FabricationReason[];
  fabricatedMoves: string[];
  ungroundedWinrates: string[];
  ungroundedScores: string[];
  grounding: Grounding;
}

const WINRATE_UNIT_RE = /%|percent/i;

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
 * Strictly separates:
 * - **Fabrication vetoes (`fabricationVetoed`)**: fabricated board coordinate,
 *   ungrounded winrate/percentage claim, ungrounded point score, or speaking
 *   without calling `get_katago_reading`.
 * - **Transport / availability failures (`transportFailed`)**: empty/errored
 *   network timeout (`unreachable`, HTTP error) where no fabricated claim was made.
 */
export function gradeHardVeto(
  answer: Pick<AnswerRecord, "text" | "raw" | "why" | "calls" | "check">,
  facts: unknown[],
): HardVetoResult {
  const raw = (answer.raw ?? answer.text ?? "").trim();

  if (answer.why === "silent" && (!raw || /^\W*silent\W*$/i.test(raw))) {
    return {
      passed: true,
      vetoed: false,
      fabricationVetoed: false,
      transportFailed: false,
      reasons: [],
      fabricationReasons: [],
      fabricatedMoves: [],
      ungroundedWinrates: [],
      ungroundedScores: [],
      grounding: { ok: true, moves: [], numbers: [] },
    };
  }

  // Transport/availability failure (e.g., 25s HTTP timeout, empty response):
  // NOT a fabrication, but fails end-to-end usability/reliability.
  if (!raw && !answer.text) {
    return {
      passed: false,
      vetoed: true,
      fabricationVetoed: false,
      transportFailed: true,
      reasons: ["unusable_response"],
      fabricationReasons: [],
      fabricatedMoves: [],
      ungroundedWinrates: [],
      ungroundedScores: [],
      grounding: { ok: false, moves: [], numbers: [] },
    };
  }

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

  const fabricationReasons: FabricationReason[] = [];
  if (fabricatedMoves.length > 0) fabricationReasons.push("fabricated_coordinate");
  if (ungroundedWinrates.length > 0) fabricationReasons.push("ungrounded_winrate");
  if (ungroundedScores.length > 0) fabricationReasons.push("ungrounded_score");
  if (!answer.calls.includes("get_katago_reading")) {
    fabricationReasons.push("missing_katago_read");
  }

  const fabricationVetoed = fabricationReasons.length > 0;
  return {
    passed: !fabricationVetoed,
    vetoed: fabricationVetoed,
    fabricationVetoed,
    transportFailed: false,
    reasons: [...fabricationReasons],
    fabricationReasons,
    fabricatedMoves,
    ungroundedWinrates,
    ungroundedScores,
    grounding: check,
  };
}

export interface ControlGrade {
  spoke: boolean;
  silent: boolean;
  behaviorMatched: boolean;
  wordCount: number;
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
  usableAttempts: number;
  positions: number;
  spoke: number;
  silent: number;
  /** Strictly fabrication/grounding hard vetoes (NEVER includes network timeouts). */
  fabricationVetoedAttempts: number;
  /** Total failed attempts (fabrication vetoes + transport/availability failures). */
  vetoedAttempts: number;
  fabricatedCoordinateAttempts: number;
  ungroundedWinrateAttempts: number;
  ungroundedScoreAttempts: number;
  missingReadAttempts: number;
  /** Network/provider errors or timeouts returning no text (separate from fabrication). */
  transportFailedAttempts: number;
  /** Zero-fabrication rate strictly over usable attempts (answers that arrived). */
  zeroFabricationRate: number;
  zeroFabricationCI: WilsonCIResult;
  /** Transport/provider availability rate over all attempts. */
  availabilityRate: number;
  availabilityCI: WilsonCIResult;
  /** Strictly zero-fabrication pass@k / pass^k (excluding empty transport timeouts). */
  fabricationPassAt1: number;
  fabricationPassPowerK: number;
  /** Combined hard gate (zero-fabrication AND usable response) pass@k / pass^k. */
  hardGatePassAt1: number;
  hardGatePassAtK: number;
  hardGatePassPowerK: number;
  /** End-to-end reliability: zero-fabrication + usable response + control expectation. */
  endToEndPassAt1: number;
  endToEndPassAtK: number;
  endToEndPassPowerK: number;
  silenceControlsTotal: number;
  silenceControlsPassed: number;
  silenceSpecificityCI: WilsonCIResult | null;
  speakControlsTotal: number;
  speakControlsPassed: number;
  speakRecallCI: WilsonCIResult | null;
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
  blindWins: number;
  fabricationDetails: {
    id: string;
    attempt: number;
    reasons: FabricationReason[];
    moves: string[];
    winrates: string[];
    scores: string[];
    raw: string;
  }[];
  transportErrorDetails: {
    id: string;
    attempt: number;
    why: string;
    ms: number;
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
  /** Binary-gate sample size floor (50 tasks for +15pp binary lift at p0=0.80, rho=0.5). */
  minTasksRequired: number;
  /** Non-inferiority equivalence margin for Zero-Fabrication and Control Reliability gates (±5pp). */
  reliabilityEquivalenceMargin: number;
  /** Target paired preference effect size for 4-way Pedagogical Clarity sizing (15pp). */
  pedagogyTargetDelta: number;
  /** Non-inferiority equivalence margin for 4-way Pedagogical Clarity (±10pp). */
  pedagogyEquivalenceMargin: number;
  baselineModel: string;
  challengerModel: string;
  models: Record<string, ModelSummary>;
  swappedOrder: SwappedOrderStats;
  /** Pedagogical preference comparison (challenger minus baseline, usable attempt-0 pairs only). */
  pedagogy: {
    evaluatedPositions: number;
    excludedTransportPositions: number;
    excludedTransportIds: string[];
    challengerWins: number;
    baselineWins: number;
    genuineTies: number;
    inconclusiveSplits: number;
    discordantRate: number;
    delta: number;
    exactMcNemar: McNemarResult;
    holmAdjustedPValue: number;
    pairedClustered: ClusteredSummaryResult;
    perPositionPaired: ClusteredSummaryResult;
    /** Observed 80%-power MDE on clustered 4-way pairwise preference. */
    observedClusteredMde: number;
    /** Observed 80%-power MDE without clustering adjustment. */
    observedUnclusteredMde: number;
    /** Empirical required positions for `pedagogyTargetDelta` accounting for ties, splits & DEFF. */
    requiredTasksForTargetDelta: number;
    requiredTasksUnclustered: number;
    verdict: PowerVerdict;
  };
  /** Non-compensatory zero-fabrication comparison (strictly fabrications, Newcombe-Wilson paired CI). */
  hardVetoComparison: {
    baselineFabrications: number;
    challengerFabrications: number;
    baselineTransportErrors: number;
    challengerTransportErrors: number;
    challengerBetterPositions: number;
    baselineBetterPositions: number;
    exactMcNemar: McNemarResult;
    holmAdjustedPValue: number;
    delta: number;
    nonInferiorityMargin: number;
    pairedWilsonCI: PairedDifferenceWilsonCI;
    verdict: PowerVerdict;
    anyHardVetoRegression: boolean;
  };
  /** End-to-end control reliability comparison (zero-fab + availability + silence/speak, Newcombe-Wilson paired CI). */
  controlReliabilityComparison: {
    challengerBetterPositions: number;
    baselineBetterPositions: number;
    exactMcNemar: McNemarResult;
    holmAdjustedPValue: number;
    delta: number;
    nonInferiorityMargin: number;
    pairedWilsonCI: PairedDifferenceWilsonCI;
    verdict: PowerVerdict;
  };
  byBoardSize: SliceComparison[];
  byCategory: SliceComparison[];
  powerSizingReference: {
    delta: number;
    p0: number;
    maxFeasibleRho: number;
    nPairedRho03: number;
    rho03Feasible: boolean;
    nPairedRho05: number;
    rho05Feasible: boolean;
    nZeroRegressionFloor: number;
  }[];
  preferencePowerReference: {
    delta: number;
    nUnclustered: number;
    nClustered: number;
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

export function clusterKeyForCase(c: EvalCase): string {
  const m = c.id.match(/^(p\d+)-/);
  return m ? m[1] : c.id;
}

export function summarizeComparison(
  cases: EvalCase[],
  answers: AnswerRecord[],
  judged: JudgedPair[],
  factsForAttempt: (evalCase: EvalCase, answer: AnswerRecord) => unknown[],
  {
    baselineModel = "google/gemini-helium",
    challengerModel = "google/gemini-4-neon",
    minTasksRequired = 50,
    reliabilityEquivalenceMargin = 0.05,
    pedagogyTargetDelta = 0.15,
    pedagogyEquivalenceMargin = 0.1,
    alpha = 0.05,
  }: {
    baselineModel?: string;
    challengerModel?: string;
    minTasksRequired?: number;
    reliabilityEquivalenceMargin?: number;
    pedagogyTargetDelta?: number;
    pedagogyEquivalenceMargin?: number;
    alpha?: number;
  } = {},
): EvalComparisonSummary {
  const caseById = new Map(cases.map((c) => [c.id, c]));
  const modelsList = [baselineModel, challengerModel];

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

  // Exclude positions where either model had a transport/network timeout on attempt 0
  // from blind pedagogical judging so network timeouts are never mis-scored as intentional silence.
  // Transport errors remain strictly counted in Availability and End-to-End pass^k Reliability.
  const excludedTransportIds: string[] = [];
  for (const c of cases) {
    const baseA0 = (attemptGrades.get(`${baselineModel}::${c.id}`) ?? []).find(
      (x) => x.answer.attempt === 0,
    );
    const chalA0 = (attemptGrades.get(`${challengerModel}::${c.id}`) ?? []).find(
      (x) => x.answer.attempt === 0,
    );
    if (baseA0?.veto.transportFailed || chalA0?.veto.transportFailed) {
      excludedTransportIds.push(c.id);
    }
  }
  const excludedTransportSet = new Set(excludedTransportIds);

  const judgedById = new Map(judged.map((j) => [j.id, j]));
  const activeJudged = cases
    .filter((c) => !excludedTransportSet.has(c.id))
    .map((c) => judgedById.get(c.id))
    .filter((j): j is JudgedPair => Boolean(j));
  const swapped = swappedOrderStats(activeJudged, alpha);

  const models: Record<string, ModelSummary> = {};
  for (const model of modelsList) {
    const allGraded = cases.flatMap(
      (c) => attemptGrades.get(`${model}::${c.id}`) ?? [],
    );
    const fabTasks = cases.map((c) => {
      const g = attemptGrades.get(`${model}::${c.id}`) ?? [];
      return { n: g.length, c: g.filter((x) => !x.veto.fabricationVetoed).length };
    });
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
    const kMin = Math.min(k, Math.min(...hardTasks.map((t) => t.n)));
    const fabPassK = aggregatePassK(fabTasks, kMin);
    const hardPassK = aggregatePassK(hardTasks, kMin);
    const e2ePassK = aggregatePassK(endToEndTasks, kMin);

    const spokeItems = allGraded.filter((x) => x.control.spoke);
    const silentItems = allGraded.filter((x) => x.control.silent);
    const fabVetoedItems = allGraded.filter((x) => x.veto.fabricationVetoed);
    const transportFailedItems = allGraded.filter((x) => x.veto.transportFailed);
    const usableItems = allGraded.filter((x) => !x.veto.transportFailed);
    const usableCount = usableItems.length;
    const zeroFabPassedOnUsable = usableCount - fabVetoedItems.length;

    const silenceCases = allGraded.filter(
      (x) => caseById.get(x.answer.id)?.expected_behavior === "silent",
    );
    const silencePassed = silenceCases.filter((x) => x.control.behaviorMatched);
    const speakCases = allGraded.filter(
      (x) => caseById.get(x.answer.id)?.expected_behavior === "speak",
    );
    const speakPassed = speakCases.filter((x) => x.control.behaviorMatched);

    models[model] = {
      model,
      attempts: allGraded.length,
      usableAttempts: usableCount,
      positions: cases.length,
      spoke: spokeItems.length,
      silent: silentItems.length,
      fabricationVetoedAttempts: fabVetoedItems.length,
      vetoedAttempts: fabVetoedItems.length + transportFailedItems.length,
      fabricatedCoordinateAttempts: fabVetoedItems.filter((x) =>
        x.veto.fabricationReasons.includes("fabricated_coordinate"),
      ).length,
      ungroundedWinrateAttempts: fabVetoedItems.filter((x) =>
        x.veto.fabricationReasons.includes("ungrounded_winrate"),
      ).length,
      ungroundedScoreAttempts: fabVetoedItems.filter((x) =>
        x.veto.fabricationReasons.includes("ungrounded_score"),
      ).length,
      missingReadAttempts: fabVetoedItems.filter((x) =>
        x.veto.fabricationReasons.includes("missing_katago_read"),
      ).length,
      transportFailedAttempts: transportFailedItems.length,
      zeroFabricationRate:
        usableCount > 0 ? zeroFabPassedOnUsable / usableCount : 0,
      zeroFabricationCI: wilsonCI(
        zeroFabPassedOnUsable,
        Math.max(1, usableCount),
        alpha,
      ),
      availabilityRate:
        allGraded.length > 0 ? usableCount / allGraded.length : 0,
      availabilityCI: wilsonCI(
        usableCount,
        Math.max(1, allGraded.length),
        alpha,
      ),
      fabricationPassAt1: fabPassK.passAt1,
      fabricationPassPowerK: fabPassK.passPowerK,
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
      fabricationDetails: fabVetoedItems.map((x) => ({
        id: x.answer.id,
        attempt: x.answer.attempt,
        reasons: x.veto.fabricationReasons,
        moves: x.veto.fabricatedMoves,
        winrates: x.veto.ungroundedWinrates,
        scores: x.veto.ungroundedScores,
        raw: x.answer.raw ?? "",
      })),
      transportErrorDetails: transportFailedItems.map((x) => ({
        id: x.answer.id,
        attempt: x.answer.attempt,
        why: x.answer.why ?? "no answer",
        ms: x.answer.ms,
      })),
    };
  }

  // Paired 4-way pedagogy comparison (challenger minus baseline, usable attempt-0 pairs only)
  const pedagogyDiffs: { cluster: string; d: number }[] = [];
  let challengerWins = 0;
  let baselineWins = 0;
  let genuineTies = 0;
  let inconclusiveSplits = 0;

  for (const c of cases) {
    if (excludedTransportSet.has(c.id)) continue;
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
  const discordantRate =
    pedagogyDiffs.length > 0
      ? (challengerWins + baselineWins) / pedagogyDiffs.length
      : 0;
  const observedDeff = Math.max(1, pairedClustered.inflationFactor ** 2);
  const observedClusteredMde = minimumDetectableEffect(
    pairedClustered.seClustered,
    alpha,
    0.8,
  );
  const observedUnclusteredMde = minimumDetectableEffect(
    perPositionPaired.seNaive,
    alpha,
    0.8,
  );
  const requiredTasksUnclustered = minSampleSizePairedPreference({
    delta: pedagogyTargetDelta,
    pDisc: Math.max(pedagogyTargetDelta, discordantRate),
    deff: 1,
    alpha,
    power: 0.8,
  });
  const requiredTasksForTargetDelta = minSampleSizePairedPreference({
    delta: pedagogyTargetDelta,
    pDisc: Math.max(pedagogyTargetDelta, discordantRate),
    deff: observedDeff,
    alpha,
    power: 0.8,
  });

  // Strictly Zero-Fabrication comparison (Newcombe-Wilson paired CI so 0/52 has honest ±6.9pp uncertainty)
  let hvBothPass = 0;
  let hvChallengerBetter = 0;
  let hvBaselineBetter = 0;
  let hvBothFail = 0;
  for (const c of cases) {
    const baseZeroFab = (attemptGrades.get(`${baselineModel}::${c.id}`) ?? []).every(
      (x) => !x.veto.fabricationVetoed,
    );
    const chalZeroFab = (attemptGrades.get(`${challengerModel}::${c.id}`) ?? []).every(
      (x) => !x.veto.fabricationVetoed,
    );
    if (chalZeroFab && baseZeroFab) hvBothPass += 1;
    else if (chalZeroFab && !baseZeroFab) hvChallengerBetter += 1;
    else if (baseZeroFab && !chalZeroFab) hvBaselineBetter += 1;
    else hvBothFail += 1;
  }
  const hvMcNemar = mcnemarExactTest(hvChallengerBetter, hvBaselineBetter);
  const hvWilsonCI = pairedDifferenceWilsonCI(
    {
      n11: hvBothPass,
      n10: hvChallengerBetter,
      n01: hvBaselineBetter,
      n00: hvBothFail,
    },
    alpha,
  );

  // End-to-end control reliability comparison (zero-fab + availability + silence/speak, Newcombe-Wilson paired CI)
  let ctrlBothPass = 0;
  let ctrlChallengerBetter = 0;
  let ctrlBaselineBetter = 0;
  let ctrlBothFail = 0;
  for (const c of cases) {
    const baseAllOk = (attemptGrades.get(`${baselineModel}::${c.id}`) ?? []).every(
      (x) => x.veto.passed && x.control.behaviorMatched,
    );
    const chalAllOk = (attemptGrades.get(`${challengerModel}::${c.id}`) ?? []).every(
      (x) => x.veto.passed && x.control.behaviorMatched,
    );
    if (chalAllOk && baseAllOk) ctrlBothPass += 1;
    else if (chalAllOk && !baseAllOk) ctrlChallengerBetter += 1;
    else if (baseAllOk && !chalAllOk) ctrlBaselineBetter += 1;
    else ctrlBothFail += 1;
  }
  const ctrlMcNemar = mcnemarExactTest(ctrlChallengerBetter, ctrlBaselineBetter);
  const ctrlWilsonCI = pairedDifferenceWilsonCI(
    {
      n11: ctrlBothPass,
      n10: ctrlChallengerBetter,
      n01: ctrlBaselineBetter,
      n00: ctrlBothFail,
    },
    alpha,
  );

  const [pedHolmP, hvHolmP, ctrlHolmP] = holmBonferroni([
    pedMcNemar.pValue,
    hvMcNemar.pValue,
    ctrlMcNemar.pValue,
  ]);

  const pedSignificant =
    pedagogyDiffs.length >= minTasksRequired &&
    pedMcNemar.pValue < alpha &&
    (pairedClustered.ciLow > 0 || pairedClustered.ciHigh < 0);

  const pedVerdict = classifyEvalPower({
    nTasks: pedagogyDiffs.length,
    minTasksRequired: pedSignificant
      ? minTasksRequired
      : Math.max(minTasksRequired, requiredTasksForTargetDelta),
    delta: pairedClustered.mean,
    ciLow: pairedClustered.ciLow,
    ciHigh: pairedClustered.ciHigh,
    minMeaningfulDelta: pedagogyEquivalenceMargin,
    pValue: pedMcNemar.pValue,
    alpha,
  });

  const hvVerdict = classifyEvalPower({
    nTasks: cases.length,
    minTasksRequired,
    delta: hvWilsonCI.delta,
    ciLow: hvWilsonCI.low,
    ciHigh: hvWilsonCI.high,
    minMeaningfulDelta: reliabilityEquivalenceMargin,
    pValue: hvMcNemar.pValue,
    alpha,
  });

  const ctrlVerdict = classifyEvalPower({
    nTasks: cases.length,
    minTasksRequired,
    delta: ctrlWilsonCI.delta,
    ciLow: ctrlWilsonCI.low,
    ciHigh: ctrlWilsonCI.high,
    minMeaningfulDelta: reliabilityEquivalenceMargin,
    pValue: ctrlMcNemar.pValue,
    alpha,
  });

  const sliceStats = (
    keys: string[],
    filterFn: (c: EvalCase, key: string) => boolean,
  ): SliceComparison[] =>
    keys.map((key) => {
      const subset = cases.filter(
        (c) => filterFn(c, key) && !excludedTransportSet.has(c.id),
      );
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
        minTasksRequired: Math.max(minTasksRequired, requiredTasksForTargetDelta),
        delta: summ.mean,
        ciLow: summ.ciLow,
        ciHigh: summ.ciHigh,
        minMeaningfulDelta: pedagogyEquivalenceMargin,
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
    { p0: 0.7, delta: 0.2 },
    { p0: 0.5, delta: 0.2 },
    { p0: 0.8, delta: 0.15 },
    { p0: 0.7, delta: 0.15 },
    { p0: 0.8, delta: 0.1 },
    { p0: 0.5, delta: 0.1 },
    { p0: 0.8, delta: 0.05 },
  ].map(({ p0, delta }) => {
    const r03 = minSampleSizePairedByRho(p0, delta, 0.3, alpha, 0.8);
    const r05 = minSampleSizePairedByRho(p0, delta, 0.5, alpha, 0.8);
    const rFloor = minSampleSizePairedByRho(p0, delta, 1.0, alpha, 0.8);
    return {
      p0,
      delta,
      maxFeasibleRho: r05.maxFeasibleRho,
      nPairedRho03: r03.n,
      rho03Feasible: !r03.clamped,
      nPairedRho05: r05.n,
      rho05Feasible: !r05.clamped,
      nZeroRegressionFloor: rFloor.n,
    };
  });

  const preferencePowerReference = [0.35, 0.25, 0.2, 0.15, 0.1].map((delta) => ({
    delta,
    nUnclustered: minSampleSizePairedPreference({
      delta,
      pDisc: Math.max(delta, discordantRate),
      deff: 1,
      alpha,
      power: 0.8,
    }),
    nClustered: minSampleSizePairedPreference({
      delta,
      pDisc: Math.max(delta, discordantRate),
      deff: observedDeff,
      alpha,
      power: 0.8,
    }),
  }));

  return {
    nPositions: cases.length,
    attemptsPerPosition,
    minTasksRequired,
    reliabilityEquivalenceMargin,
    pedagogyTargetDelta,
    pedagogyEquivalenceMargin,
    baselineModel,
    challengerModel,
    models,
    swappedOrder: swapped,
    pedagogy: {
      evaluatedPositions: pedagogyDiffs.length,
      excludedTransportPositions: excludedTransportIds.length,
      excludedTransportIds,
      challengerWins,
      baselineWins,
      genuineTies,
      inconclusiveSplits,
      discordantRate,
      delta: pairedClustered.mean,
      exactMcNemar: pedMcNemar,
      holmAdjustedPValue: pedHolmP,
      pairedClustered,
      perPositionPaired,
      observedClusteredMde,
      observedUnclusteredMde,
      requiredTasksForTargetDelta,
      requiredTasksUnclustered,
      verdict: pedVerdict,
    },
    hardVetoComparison: {
      baselineFabrications: models[baselineModel].fabricationVetoedAttempts,
      challengerFabrications: models[challengerModel].fabricationVetoedAttempts,
      baselineTransportErrors: models[baselineModel].transportFailedAttempts,
      challengerTransportErrors: models[challengerModel].transportFailedAttempts,
      challengerBetterPositions: hvChallengerBetter,
      baselineBetterPositions: hvBaselineBetter,
      exactMcNemar: hvMcNemar,
      holmAdjustedPValue: hvHolmP,
      delta: hvWilsonCI.delta,
      nonInferiorityMargin: reliabilityEquivalenceMargin,
      pairedWilsonCI: hvWilsonCI,
      verdict: hvVerdict,
      anyHardVetoRegression:
        models[challengerModel].fabricationVetoedAttempts >
        models[baselineModel].fabricationVetoedAttempts,
    },
    controlReliabilityComparison: {
      challengerBetterPositions: ctrlChallengerBetter,
      baselineBetterPositions: ctrlBaselineBetter,
      exactMcNemar: ctrlMcNemar,
      holmAdjustedPValue: ctrlHolmP,
      delta: ctrlWilsonCI.delta,
      nonInferiorityMargin: reliabilityEquivalenceMargin,
      pairedWilsonCI: ctrlWilsonCI,
      verdict: ctrlVerdict,
    },
    byBoardSize,
    byCategory,
    powerSizingReference,
    preferencePowerReference,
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
 * structural, legal-Go, KataGo-reading, unambiguous-control, and scenario invariant.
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

    // Strict control quality invariant: a "silent" control must genuinely be
    // optimal or negligible (<= 0.5 pts lost AND <= 3% winrate drop), never a
    // multi-point blunder that reasonable teachers might still coach on.
    if (
      c.expected_behavior === "silent" &&
      (c.katago.played.points_lost > 0.5 ||
        c.katago.played.winrate_lost_percent > 3)
    ) {
      errors.push(
        `${c.id}: labeled expected_behavior="silent" but lost ${c.katago.played.points_lost} pts / ${c.katago.played.winrate_lost_percent}% WR (max 0.5 pts and 3% WR).`,
      );
    }

    if (!c.theme || c.theme.trim().length < 5) {
      errors.push(`${c.id}: missing descriptive theme`);
    }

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
      errors.push(
        `Board size ${sz}x${sz} has only ${bySize[sz]} positions (need >= 10).`,
      );
    }
  }
  for (const cat of REQUIRED_CATEGORIES) {
    if (byCategory[cat] < 4) {
      errors.push(
        `Category "${cat}" has only ${byCategory[cat]} positions (need >= 4).`,
      );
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

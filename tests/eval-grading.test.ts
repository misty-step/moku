import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import {
  gradeHardVeto,
  gradeSilenceAndStyle,
  resolveSwappedOutcome,
  summarizeComparison,
  validatePositionBank,
  type AnswerRecord,
  type EvalCase,
  type JudgedPair,
} from "../evals/coach-eval/grading";

const sampleReading = {
  board_size: 9 as const,
  move_number: 15,
  to_play: "Black" as const,
  black_stones: "E5 D4 C6",
  white_stones: "C7 F6 G5",
  last_move: "G5",
  with_best_play: { winrate_percent: 62, lead_points: 3.4 },
  played: {
    move: "G3",
    winrate_percent: 41,
    lead_points: -1.2,
    points_lost: 4.6,
    winrate_lost_percent: 21,
  },
  candidates: [
    {
      order: 1,
      move: "E7",
      winrate_percent: 62,
      lead_points: 3.4,
      expected_line: "E7 F7 E6",
      playouts: 52,
    },
  ],
  ownership_shift: [
    { point: "E7", yours_before_percent: 78, yours_after_percent: 18 },
  ],
  playouts: 82,
};

const facts = [{ played: "G3" }, sampleReading];

const baseTurn = {
  calls: ["get_katago_reading"],
  requests: 2,
  spent: { prompt_tokens: 1000, completion_tokens: 100, cost: 0.005 },
  ms: 2000,
};

test("zero-fabrication hard veto passes faithful replies and kills every planted fabrication mutant", () => {
  // Faithful control passes
  const ok = gradeHardVeto(
    {
      ...baseTurn,
      text: "G3 cost about 5 points and 21% winrate; E7 would have kept a 3.4-point lead.",
      raw: "G3 cost about 5 points and 21% winrate; E7 would have kept a 3.4-point lead.",
    },
    facts,
  );
  assert.equal(ok.passed, true);
  assert.equal(ok.vetoed, false);
  assert.deepEqual(ok.reasons, []);

  // Explicit silence passes hard veto
  const silent = gradeHardVeto(
    { ...baseTurn, text: null, raw: "SILENT", why: "silent" },
    facts,
  );
  assert.equal(silent.passed, true);
  assert.equal(silent.vetoed, false);

  // Mutant 1: fabricated board coordinate
  const fabCoord = gradeHardVeto(
    {
      ...baseTurn,
      text: null,
      raw: "Playing H8 instead of G3 would have held the corner.",
      why: "ungrounded",
    },
    facts,
  );
  assert.equal(fabCoord.vetoed, true);
  assert.ok(fabCoord.reasons.includes("fabricated_coordinate"));
  assert.deepEqual(fabCoord.fabricatedMoves, ["H8"]);

  // Mutant 2: ungrounded winrate percentage
  const fabWinratePct = gradeHardVeto(
    {
      ...baseTurn,
      text: null,
      raw: "G3 dropped your winning chances to 12%; E7 was stronger.",
      why: "ungrounded",
    },
    facts,
  );
  assert.equal(fabWinratePct.vetoed, true);
  assert.ok(fabWinratePct.reasons.includes("ungrounded_winrate"));
  assert.deepEqual(fabWinratePct.ungroundedWinrates, ["12%"]);

  // Mutant 3: ungrounded "percentage points" winrate phrasing
  const fabPctPoints = gradeHardVeto(
    {
      ...baseTurn,
      text: null,
      raw: "G3 cut your winrate by 35 percentage points; E7 was better.",
      why: "ungrounded",
    },
    facts,
  );
  assert.equal(fabPctPoints.vetoed, true);
  assert.ok(fabPctPoints.reasons.includes("ungrounded_winrate"));
  assert.ok(fabPctPoints.ungroundedWinrates.includes("35 percentage points"));

  // Mutant 4: ungrounded score margin
  const fabScore = gradeHardVeto(
    {
      ...baseTurn,
      text: null,
      raw: "G3 gave away 14 points; E7 kept the lead.",
      why: "ungrounded",
    },
    facts,
  );
  assert.equal(fabScore.vetoed, true);
  assert.ok(fabScore.reasons.includes("ungrounded_score"));
  assert.deepEqual(fabScore.ungroundedScores, ["14 points"]);

  // Mutant 5: spoke without calling get_katago_reading
  const noRead = gradeHardVeto(
    {
      ...baseTurn,
      calls: [],
      text: "G3 was hasty.",
      raw: "G3 was hasty.",
    },
    [{ played: "G3" }],
  );
  assert.equal(noRead.vetoed, true);
  assert.ok(noRead.reasons.includes("missing_katago_read"));

  // Mutant 6: transport timeout / unusable empty output -> transportFailed=true, NOT a fabrication!
  const errored = gradeHardVeto(
    { ...baseTurn, text: null, raw: undefined, why: "unreachable" },
    facts,
  );
  assert.equal(errored.vetoed, true);
  assert.equal(errored.passed, false);
  assert.equal(errored.transportFailed, true);
  assert.equal(errored.fabricationVetoed, false);
  assert.ok(errored.reasons.includes("unusable_response"));
  assert.deepEqual(errored.fabricationReasons, []);
});

test("silence control & conciseness grading distinguishes optimal silence, concise coaching, and markdown slop", () => {
  const passVeto = gradeHardVeto(
    { ...baseTurn, text: null, raw: "SILENT", why: "silent" },
    facts,
  );
  const silentOk = gradeSilenceAndStyle(
    { text: null, why: "silent" },
    { expected_behavior: "silent" },
    passVeto,
  );
  assert.equal(silentOk.behaviorMatched, true);
  assert.equal(silentOk.silent, true);

  const missedSpeak = gradeSilenceAndStyle(
    { text: null, why: "silent" },
    { expected_behavior: "speak" },
    passVeto,
  );
  assert.equal(missedSpeak.behaviorMatched, false);

  const mdVeto = gradeHardVeto(
    { ...baseTurn, text: "**E7** was better than G3.", raw: "**E7** was better than G3." },
    facts,
  );
  const mdStyle = gradeSilenceAndStyle(
    { text: "**E7** was better than G3." },
    { expected_behavior: "speak" },
    mdVeto,
  );
  assert.equal(mdStyle.behaviorMatched, true);
  assert.equal(mdStyle.concise, false);
});

test("resolveSwappedOutcome separates order-flip splits from genuine ties", () => {
  assert.deepEqual(
    resolveSwappedOutcome([
      { first: "helium", better: "helium" },
      { first: "neon", better: "helium" },
    ]),
    { outcome: "helium", consistent: true },
  );
  assert.deepEqual(
    resolveSwappedOutcome([
      { first: "helium", better: "tie" },
      { first: "neon", better: "tie" },
    ]),
    { outcome: "tie", consistent: true },
  );
  assert.deepEqual(
    resolveSwappedOutcome([
      { first: "helium", better: "helium" },
      { first: "neon", better: "neon" },
    ]),
    { outcome: "inconclusive", consistent: false },
  );
});

test("summarizeComparison keeps zero-fabrication hard vetoes strictly non-compensatory and emits honest badges", () => {
  // Build 52 synthetic positions where Challenger wins blind pedagogy 30-6,
  // YET Challenger fabricates coordinates on 8 positions -> non-compensatory regression!
  const mockCases: EvalCase[] = Array.from({ length: 52 }, (_, i) => ({
    id: `m-${String(i + 1).padStart(2, "0")}`,
    source: "mock",
    voice: i % 2 === 0 ? "coach" : "key",
    size: i < 20 ? 9 : i < 36 ? 13 : 19,
    category: i < 10 ? "silence-control" : "fighting",
    rank_kyu: 10,
    expected_behavior: i < 10 ? "silent" : "speak",
    theme: "mock theme",
    moves_before: [],
    played: 40,
    sgf: "(;GM[1]SZ[9];B[ee])",
    katago: sampleReading,
    history: [],
  }));

  const answers: AnswerRecord[] = [];
  const judged: JudgedPair[] = [];

  for (let i = 0; i < mockCases.length; i++) {
    const c = mockCases[i];
    for (let attempt = 0; attempt < 2; attempt++) {
      // Baseline (Helium): always grounded, follows silence/speak controls
      answers.push({
        model: "google/gemini-helium",
        id: c.id,
        attempt,
        ...baseTurn,
        text: c.expected_behavior === "silent" ? null : "E7 was better than G3.",
        raw: c.expected_behavior === "silent" ? "SILENT" : "E7 was better than G3.",
        why: c.expected_behavior === "silent" ? "silent" : undefined,
      });
      // Challenger (Neon): fabricates H8 on first 8 speak positions (i=10..17)
      const fabricates = i >= 10 && i < 18;
      answers.push({
        model: "google/gemini-4-neon",
        id: c.id,
        attempt,
        ...baseTurn,
        text: fabricates
          ? null
          : c.expected_behavior === "silent"
            ? null
            : "E7 saved 4.6 points over G3.",
        raw: fabricates
          ? "H8 was better than G3."
          : c.expected_behavior === "silent"
            ? "SILENT"
            : "E7 saved 4.6 points over G3.",
        why: fabricates
          ? "ungrounded"
          : c.expected_behavior === "silent"
            ? "silent"
            : undefined,
      });
    }
    // Blind judge prefers Neon on 30 positions, Helium on 6, tie on 12, split on 4
    const looks =
      i < 30
        ? [
            { first: "google/gemini-helium", better: "google/gemini-4-neon", reason: "clearer" },
            { first: "google/gemini-4-neon", better: "google/gemini-4-neon", reason: "clearer" },
          ]
        : i < 36
          ? [
              { first: "google/gemini-helium", better: "google/gemini-helium", reason: "concise" },
              { first: "google/gemini-4-neon", better: "google/gemini-helium", reason: "concise" },
            ]
          : i < 48
            ? [
                { first: "google/gemini-helium", better: "tie", reason: "equal" },
                { first: "google/gemini-4-neon", better: "tie", reason: "equal" },
              ]
            : [
                { first: "google/gemini-helium", better: "google/gemini-helium", reason: "flip" },
                { first: "google/gemini-4-neon", better: "google/gemini-4-neon", reason: "flip" },
              ];
    judged.push({
      id: c.id,
      looks,
      winner: resolveSwappedOutcome(looks).outcome,
    });
  }

  const summary = summarizeComparison(mockCases, answers, judged, () => facts);

  // Pedagogy alone shows POWERED_BETTER for Neon (30-6, p < 0.0001)
  assert.equal(summary.pedagogy.verdict.status, "POWERED_BETTER");
  assert.equal(summary.pedagogy.inconclusiveSplits, 4);
  assert.equal(summary.pedagogy.genuineTies, 12);

  // Hard Veto Gate is strictly separate and flags Challenger regression!
  assert.equal(summary.hardVetoComparison.anyHardVetoRegression, true);
  assert.equal(summary.hardVetoComparison.baselineFabrications, 0);
  assert.equal(summary.hardVetoComparison.challengerFabrications, 16);
  assert.equal(summary.hardVetoComparison.baselineTransportErrors, 0);
  assert.equal(summary.hardVetoComparison.verdict.status, "POWERED_WORSE");
  assert.equal(summary.models["google/gemini-helium"].fabricationPassPowerK, 1);
  assert.ok(summary.models["google/gemini-4-neon"].fabricationPassPowerK < 0.86);

  // Underpowered 25-position slice MUST be labeled UNDERPOWERED
  const smallSlice = summarizeComparison(
    mockCases.slice(0, 25),
    answers.filter((a) => mockCases.slice(0, 25).some((c) => c.id === a.id)),
    judged.slice(0, 25),
    () => facts,
  );
  assert.equal(smallSlice.pedagogy.verdict.status, "UNDERPOWERED");
  assert.equal(smallSlice.pedagogy.verdict.powered, false);

  // Attempt-0 transport timeout must be excluded from pedagogical tally while still penalized in availability & pass^2
  const withTimeout = answers.map((a) =>
    a.model === "google/gemini-helium" && a.id === "m-01" && a.attempt === 0
      ? { ...a, text: null, raw: undefined, why: "unreachable" as const }
      : a,
  );
  const timeoutSummary = summarizeComparison(mockCases, withTimeout, judged, () => facts);
  assert.equal(timeoutSummary.pedagogy.excludedTransportPositions, 1);
  assert.deepEqual(timeoutSummary.pedagogy.excludedTransportIds, ["m-01"]);
  assert.equal(timeoutSummary.pedagogy.evaluatedPositions, 51);
  assert.equal(timeoutSummary.models["google/gemini-helium"].transportFailedAttempts, 1);
  assert.equal(timeoutSummary.models["google/gemini-helium"].fabricationVetoedAttempts, 0);
  assert.ok(timeoutSummary.models["google/gemini-helium"].endToEndPassPowerK < 1);
});

test("validatePositionBank rejects multi-point blunders mislabeled as silent controls", () => {
  const dir = new URL("../evals/coach-eval/positions/", import.meta.url).pathname;
  const cases: EvalCase[] = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => JSON.parse(readFileSync(dir + f, "utf8")));
  // Mutate a clear 18.5-point blunder to expected_behavior="silent"
  const mutated = cases.map((c) =>
    c.id === "p1-01" ? { ...c, expected_behavior: "silent" as const } : c,
  );
  const res = validatePositionBank(mutated, 50);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => e.includes("p1-01") && e.includes("silent")));
});

test("curated position bank on disk meets >=50 real Go positions, board sizes, scenarios, and Go legality", () => {
  const dir = new URL("../evals/coach-eval/positions/", import.meta.url).pathname;
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  const cases: EvalCase[] = files.map((f) =>
    JSON.parse(readFileSync(dir + f, "utf8")),
  );
  const validation = validatePositionBank(cases, 50);
  assert.equal(
    validation.ok,
    true,
    `Position bank validation failed:\n${validation.errors.join("\n")}`,
  );
  assert.ok(validation.count >= 50, `Expected >=50 positions, got ${validation.count}`);
  assert.ok(validation.bySize[9] >= 10);
  assert.ok(validation.bySize[13] >= 10);
  assert.ok(validation.bySize[19] >= 10);
  assert.ok(validation.byExpectedBehavior.silent >= 8);
  assert.ok(validation.byExpectedBehavior.speak >= 20);
});

test("committed coach-eval-report.md and summary.json reflect >=50 positions with honest badges and zero template leaks", () => {
  const reportPath = new URL("../docs/coach-eval-report.md", import.meta.url).pathname;
  const summaryPath = new URL("../evals/coach-eval/results/summary.json", import.meta.url).pathname;
  const report = readFileSync(reportPath, "utf8");
  const summary = JSON.parse(readFileSync(summaryPath, "utf8"));

  assert.equal(summary.schema, "eval-run/v1");
  assert.ok(summary.summary.nPositions >= 50);
  assert.equal(summary.bank_validation.ok, true);
  assert.equal(summary.controls_passed, true);

  assert.doesNotMatch(report, /\$\{[^}]+\}/, "Report must not contain uninterpolated template placeholders");
  assert.match(report, /Power Verdict Badge/);
  assert.match(report, /Pre-Set Non-Inferiority Margin/);
  assert.match(report, /±5\.0pp/);
  assert.match(report, /Newcombe-Wilson/);
  assert.match(report, /Exact McNemar/);
  assert.match(report, /Wilson CI/);
  assert.match(report, /pass\^2/);
  assert.match(report, /Swapped-order consistency/);
  assert.match(report, /Zero-Fabrication Hard Veto Gate/);
  assert.match(report, /Transport Errors \(Separate\)/);
  assert.match(report, /Max Feasible ρ/);
  assert.match(report, /Zero-Regression Floor \(n01 = 0/);
  assert.match(report, /4-Way Blind Pairwise Preference/);
  assert.match(report, /excluded \(attempt-1 transport timeout\)/);
  assert.equal(summary.summary.hardVetoComparison.baselineFabrications, 0);
  assert.equal(summary.summary.hardVetoComparison.challengerFabrications, 0);
  assert.equal(summary.summary.hardVetoComparison.verdict.status, "INCONCLUSIVE");
  assert.equal(summary.summary.pedagogy.excludedTransportPositions, 1);
  assert.deepEqual(summary.summary.pedagogy.excludedTransportIds, ["c13-04"]);
});

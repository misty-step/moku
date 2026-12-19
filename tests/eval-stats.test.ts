import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregatePassK,
  binomialCdf,
  classifyEvalPower,
  clopperPearsonCI,
  clusteredSummary,
  designEffect,
  holmBonferroni,
  judgeCalibrationMetrics,
  mcnemarExactTest,
  minSampleSizePairedByRho,
  minSampleSizePairedMcNemar,
  minSampleSizePairedPreference,
  minSampleSizeTwoProportion,
  minimumDetectableEffect,
  normalCdf,
  normalInv,
  pairedDifferenceWilsonCI,
  passAtK,
  passPowerK,
  roganGladenAdjust,
  roganGladenCI,
  swappedOrderStats,
  wilsonCI,
} from "../evals/coach-eval/stats";

test("normal CDF and inverse satisfy standard quantile benchmarks", () => {
  assert.ok(Math.abs(normalInv(0.975) - 1.95996398) < 1e-5);
  assert.ok(Math.abs(normalInv(0.8) - 0.84162123) < 1e-5);
  assert.ok(Math.abs(normalCdf(1.95996398) - 0.975) < 1e-5);
  assert.ok(Math.abs(normalCdf(-1.95996398) - 0.025) < 1e-5);
});

test("Wilson and Clopper-Pearson binomial CIs bracket estimates and stay within [0, 1]", () => {
  const cp30 = clopperPearsonCI(27, 30, 0.05);
  assert.ok(Math.abs(cp30.low - 0.7347) < 0.001, `got low=${cp30.low}`);
  assert.ok(Math.abs(cp30.high - 0.9789) < 0.001, `got high=${cp30.high}`);

  const cp50 = clopperPearsonCI(45, 50, 0.05);
  assert.ok(Math.abs(cp50.low - 0.7819) < 0.001, `got low=${cp50.low}`);
  assert.ok(Math.abs(cp50.high - 0.9667) < 0.001, `got high=${cp50.high}`);

  const cp100 = clopperPearsonCI(90, 100, 0.05);
  assert.ok(Math.abs(cp100.low - 0.8238) < 0.001, `got low=${cp100.low}`);
  assert.ok(Math.abs(cp100.high - 0.951) < 0.001, `got high=${cp100.high}`);

  const w50 = wilsonCI(45, 50, 0.05);
  assert.ok(cp50.low < w50.low && cp50.high > w50.high);
  assert.ok(w50.low > 0.78 && w50.high < 0.96);

  // Boundary counts k=0 and k=n
  const cp0 = clopperPearsonCI(0, 30, 0.05);
  assert.equal(cp0.low, 0);
  assert.ok(cp0.high > 0.11 && cp0.high < 0.12);
  const wFull = wilsonCI(50, 50, 0.05);
  assert.equal(wFull.high, 1);
  assert.ok(wFull.low > 0.92 && wFull.low < 0.94);

  // Newcombe-Wilson paired CI must NOT collapse to zero-width [0, 0] on 0/52 discordant pairs!
  const nwZero52 = pairedDifferenceWilsonCI({ n11: 52, n10: 0, n01: 0, n00: 0 }, 0.05);
  assert.equal(nwZero52.delta, 0);
  assert.ok(Math.abs(nwZero52.low + 0.0688) < 0.002, `got low=${nwZero52.low}`);
  assert.ok(Math.abs(nwZero52.high - 0.0688) < 0.002, `got high=${nwZero52.high}`);
  // At n=74, 0/74 narrows inside ±5.0pp
  const nwZero74 = pairedDifferenceWilsonCI({ n11: 74, n10: 0, n01: 0, n00: 0 }, 0.05);
  assert.ok(nwZero74.high < 0.05 && nwZero74.low > -0.05);
});

test("minimum sample size formulas match supercortex Frontier Eval Standard power tables", () => {
  const nUnpaired = minSampleSizeTwoProportion(0.5, 0.1, 0.05, 0.8);
  assert.ok(nUnpaired >= 385 && nUnpaired <= 395, `expected ~388, got ${nUnpaired}`);

  const n80 = minSampleSizeTwoProportion(0.8, 0.1, 0.05, 0.8);
  assert.ok(n80 >= 195 && n80 <= 205, `expected ~199, got ${n80}`);

  const nPaired = minSampleSizePairedMcNemar(0.8, 0.1, 0.14, 0.05, 0.8);
  assert.ok(nPaired >= 100 && nPaired <= 115, `expected ~107, got ${nPaired}`);
  assert.ok(nPaired < n80);

  assert.equal(minSampleSizePairedByRho(0.5, 0.1, 0.5).n, 198);
  assert.equal(minSampleSizePairedByRho(0.5, 0.1, 0.7).n, 121);
  assert.equal(minSampleSizePairedByRho(0.8, 0.1, 0.5).n, 108);
  const clamped80to95 = minSampleSizePairedByRho(0.8, 0.15, 0.5);
  assert.equal(clamped80to95.n, 50);
  assert.equal(clamped80to95.clamped, true);
  assert.ok(Math.abs(clamped80to95.maxFeasibleRho - 0.4588) < 0.002);
  // Feasible rho=0.3 at p0=0.80 -> 0.95 is NOT clamped and needs ~60
  const feasible80to95 = minSampleSizePairedByRho(0.8, 0.15, 0.3);
  assert.equal(feasible80to95.clamped, false);
  assert.equal(feasible80to95.n, 60);
  assert.equal(minSampleSizePairedByRho(0.8, 0.1, 0.7).clamped, true);
  assert.equal(minSampleSizePairedByRho(0.8, 0.1, 0.7).n, 77);

  // 4-way paired preference sizing & MDE accounting for discordant rate and clustering DEFF
  assert.ok(Math.abs(minimumDetectableEffect(0.1, 0.05, 0.8) - 0.28016) < 0.001);
  const nPrefUnclustered = minSampleSizePairedPreference({ delta: 0.15, pDisc: 0.58, deff: 1 });
  const nPrefClustered = minSampleSizePairedPreference({ delta: 0.15, pDisc: 0.58, deff: 1.56 });
  assert.ok(nPrefUnclustered >= 195 && nPrefUnclustered <= 210, `got ${nPrefUnclustered}`);
  assert.ok(nPrefClustered > nPrefUnclustered * 1.5, `expected clustered > 1.5x unclustered, got ${nPrefClustered}`);
});

test("exact McNemar test reproduces Moku 11-3 p=0.0574 and boundary sweeps", () => {
  const moku25 = mcnemarExactTest(11, 3);
  assert.equal(moku25.nDisc, 14);
  assert.ok(Math.abs(moku25.pValue - 0.05737) < 0.0005, `got p=${moku25.pValue}`);

  const sweep = mcnemarExactTest(10, 0);
  assert.ok(Math.abs(sweep.pValue - 2 / 1024) < 1e-9);

  assert.equal(mcnemarExactTest(0, 0).pValue, 1);
  assert.ok(binomialCdf(10, 5, 0.5) > 0.62 && binomialCdf(10, 5, 0.5) < 0.63);
});

test("clustered SE inflates naive SE under positive within-cluster correlation", () => {
  const clusters = [
    [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1],
    [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0],
  ];
  const res = clusteredSummary(clusters);
  assert.equal(res.nObservations, 40);
  assert.equal(res.nClusters, 10);
  assert.ok(Math.abs(res.mean - 0.6) < 1e-12);
  assert.ok(res.inflationFactor > 2.0, `expected >2x inflation, got ${res.inflationFactor}`);
  assert.equal(designEffect(4, 0.5), 2.5);
});

test("pass@k and pass^k match unbiased combinatorial estimators and aggregate cleanly", () => {
  assert.ok(Math.abs(passAtK(5, 3, 1) - 0.6) < 1e-12);
  assert.ok(Math.abs(passAtK(5, 3, 2) - 0.9) < 1e-12);
  assert.ok(Math.abs(passAtK(5, 3, 3) - 1.0) < 1e-12);
  assert.ok(Math.abs(passPowerK(5, 3, 1) - 0.6) < 1e-12);
  assert.ok(Math.abs(passPowerK(5, 3, 2) - 0.3) < 1e-12);
  assert.ok(Math.abs(passPowerK(5, 3, 3) - 0.1) < 1e-12);
  assert.equal(passPowerK(5, 3, 4), 0);

  // Two attempts per task: one task passes 2/2, one passes 1/2, one passes 0/2
  const agg = aggregatePassK(
    [
      { n: 2, c: 2 },
      { n: 2, c: 1 },
      { n: 2, c: 0 },
    ],
    2,
  );
  assert.ok(Math.abs(agg.passAt1 - 0.5) < 1e-12);
  assert.ok(Math.abs(agg.passAtK - 2 / 3) < 1e-12);
  assert.ok(Math.abs(agg.passPowerK - 1 / 3) < 1e-12);
});

test("swappedOrderStats separates genuine ties from primacy, recency, and tie-to-win splits", () => {
  const stats = swappedOrderStats([
    // Consistent A win
    { looks: [{ first: "A", better: "A" }, { first: "B", better: "A" }] },
    // Consistent B win
    { looks: [{ first: "A", better: "B" }, { first: "B", better: "B" }] },
    // Genuine tie in both orders
    { looks: [{ first: "A", better: "tie" }, { first: "B", better: "tie" }] },
    // Primacy bias (picked whichever was shown first)
    { looks: [{ first: "A", better: "A" }, { first: "B", better: "B" }] },
    // Recency bias (picked whichever was shown second)
    { looks: [{ first: "A", better: "B" }, { first: "B", better: "A" }] },
    // Tie-to-win flip
    { looks: [{ first: "A", better: "tie" }, { first: "B", better: "A" }] },
  ]);
  assert.equal(stats.total, 6);
  assert.equal(stats.consistent, 3);
  assert.equal(stats.inconsistent, 3);
  assert.equal(stats.consistencyRate, 0.5);
  assert.equal(stats.consistentWins["A"], 1);
  assert.equal(stats.consistentWins["B"], 1);
  assert.equal(stats.genuineTies, 1);
  assert.equal(stats.firstPositionBias, 1);
  assert.equal(stats.secondPositionBias, 1);
  assert.equal(stats.tieToWinFlips, 1);
});

test("judge calibration, Rogan-Gladen adjustment, and ICML 2026 delta-method CI hold", () => {
  const rg = roganGladenAdjust(0.71, 0.85, 0.85);
  assert.ok(Math.abs(rg.pAdjusted - 0.8) < 1e-9);
  assert.ok(Math.abs(rg.youdenJ - 0.7) < 1e-9);

  const cal = judgeCalibrationMetrics({ tp: 42, fp: 4, tn: 46, fn: 8 });
  assert.equal(cal.n, 100);
  assert.ok(Math.abs(cal.agreement - 0.88) < 1e-9);
  assert.ok(cal.kappa > 0.75 && cal.kappa < 0.77);

  const rgci = roganGladenCI({ pObs: 0.74, nTest: 500, tpr: 0.9, tnr: 0.9, m0: 30, m1: 30 });
  assert.ok(Math.abs(rgci.se - 0.06155) < 0.0005);
  assert.ok(Math.abs(rgci.calibrationVarianceShare - 0.841) < 0.005);
});

test("Holm-Bonferroni and all Power Verdict Badges behave conservatively", () => {
  const adj = holmBonferroni([0.01, 0.04, 0.03, 0.2]);
  assert.deepEqual(
    adj.map((x) => Number(x.toFixed(4))),
    [0.04, 0.09, 0.09, 0.2],
  );

  // 1. INVALID
  assert.equal(
    classifyEvalPower({
      nTasks: 0,
      minTasksRequired: 50,
      delta: 0,
      ciLow: 0,
      ciHigh: 0,
      validRun: false,
    }).status,
    "INVALID",
  );

  // 2. UNDERPOWERED (25 tasks < 50 floor, even if naive CI excludes 0)
  const smallN = classifyEvalPower({
    nTasks: 25,
    minTasksRequired: 50,
    delta: -0.32,
    ciLow: -0.58,
    ciHigh: -0.06,
    pValue: 0.0574,
  });
  assert.equal(smallN.status, "UNDERPOWERED");
  assert.equal(smallN.powered, false);

  // 3. POWERED_BETTER (requires n >= min, CI > 0, AND exact p < alpha)
  const better = classifyEvalPower({
    nTasks: 52,
    minTasksRequired: 50,
    delta: 0.25,
    ciLow: 0.08,
    ciHigh: 0.42,
    pValue: 0.004,
  });
  assert.equal(better.status, "POWERED_BETTER");
  assert.equal(better.powered, true);

  // Guard: if exact McNemar p >= 0.05 even when normal CI barely clears 0 -> NOT POWERED_BETTER
  const guarded = classifyEvalPower({
    nTasks: 52,
    minTasksRequired: 50,
    delta: 0.15,
    ciLow: 0.005,
    ciHigh: 0.3,
    minMeaningfulDelta: 0.15,
    pValue: 0.0574,
  });
  assert.equal(guarded.status, "INCONCLUSIVE");

  // 4. POWERED_WORSE
  const worse = classifyEvalPower({
    nTasks: 52,
    minTasksRequired: 50,
    delta: -0.25,
    ciLow: -0.42,
    ciHigh: -0.08,
    pValue: 0.004,
  });
  assert.equal(worse.status, "POWERED_WORSE");
  assert.equal(worse.powered, true);

  // 5. NON_INFERIOR
  const nonInf = classifyEvalPower({
    nTasks: 52,
    minTasksRequired: 50,
    delta: 0.02,
    ciLow: -0.08,
    ciHigh: 0.12,
    minMeaningfulDelta: 0.15,
    pValue: 0.72,
  });
  assert.equal(nonInf.status, "NON_INFERIOR");

  // 6. INCONCLUSIVE
  const incon = classifyEvalPower({
    nTasks: 52,
    minTasksRequired: 50,
    delta: 0.08,
    ciLow: -0.08,
    ciHigh: 0.24,
    minMeaningfulDelta: 0.15,
    pValue: 0.38,
  });
  assert.equal(incon.status, "INCONCLUSIVE");
});

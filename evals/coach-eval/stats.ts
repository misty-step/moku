/**
 * Zero-dependency statistical power, confidence-interval, reliability, and
 * judge-calibration kernel matching Misty Step's Frontier Eval Standard
 * (`misty-step/supercortex` evals/eval-stats/stats.mjs).
 *
 * Implements:
 * - Wilson score & exact Clopper-Pearson binomial confidence intervals
 * - Exact two-sided McNemar test & minimum sample size (paired & unpaired)
 * - Paired & clustered standard errors (Evan Miller / Anthropic 2024) + DEFF
 * - Unbiased pass@k (Chen et al. 2021) and pass^k reliability (Yao et al. 2024)
 * - Swapped-order bias consistency analysis (separating splits as inconclusive)
 * - Inter-rater Cohen's kappa, judge TPR/TNR, Rogan-Gladen prevalence adjustment,
 *   and delta-method CI (Lee et al. ICML 2026)
 * - Holm-Bonferroni step-down multiplicity correction
 * - Explicit Power Verdict Badges (POWERED_BETTER, POWERED_WORSE, NON_INFERIOR,
 *   INCONCLUSIVE, UNDERPOWERED, INVALID)
 */

// ---------------------------------------------------------------------------
// Normal distribution helpers (Abramowitz & Stegun / Acklam rational approx)
// ---------------------------------------------------------------------------

/** Standard normal CDF Phi(z). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989422804014327 * Math.exp((-z * z) / 2);
  const poly =
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const p = 1 - d * poly;
  return z >= 0 ? p : 1 - p;
}

/** Inverse standard normal CDF Phi^-1(p) (Peter Acklam approximation, |err| < 1.15e-9). */
export function normalInv(p: number): number {
  if (!(p > 0 && p < 1)) {
    throw new RangeError(`normalInv requires 0 < p < 1, got ${p}`);
  }
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.38357751867269e2, -3.066479806614716e1, 2.506628277459239,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838,
    -2.549732539343734, 4.374664141464968, 2.938163982698783,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996,
    3.754408661907416,
  ];
  const pLow = 0.02425;
  const pHigh = 1 - pLow;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (p <= pHigh) {
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) *
        q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(
    (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
    ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  );
}

// ---------------------------------------------------------------------------
// Combinatorial & exact binomial helpers
// ---------------------------------------------------------------------------

const LOG_FACT_CACHE = [0, 0];

export function logFactorial(n: number): number {
  if (!Number.isInteger(n) || n < 0) {
    throw new RangeError(
      `logFactorial requires non-negative integer, got ${n}`,
    );
  }
  while (LOG_FACT_CACHE.length <= n) {
    const k = LOG_FACT_CACHE.length;
    LOG_FACT_CACHE.push(LOG_FACT_CACHE[k - 1] + Math.log(k));
  }
  return LOG_FACT_CACHE[n];
}

export function logChoose(n: number, k: number): number {
  if (k < 0 || k > n) return -Infinity;
  return logFactorial(n) - logFactorial(k) - logFactorial(n - k);
}

export function binomialPmf(n: number, k: number, p: number): number {
  if (k < 0 || k > n) return 0;
  if (p === 0) return k === 0 ? 1 : 0;
  if (p === 1) return k === n ? 1 : 0;
  return Math.exp(
    logChoose(n, k) + k * Math.log(p) + (n - k) * Math.log(1 - p),
  );
}

/** P(X <= k) for X ~ Binomial(n, p). */
export function binomialCdf(n: number, k: number, p: number): number {
  if (k < 0) return 0;
  if (k >= n) return 1;
  let sum = 0;
  for (let i = 0; i <= k; i += 1) sum += binomialPmf(n, i, p);
  return Math.min(1, Math.max(0, sum));
}

/** P(X >= k) for X ~ Binomial(n, p). */
export function binomialSf(n: number, k: number, p: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let sum = 0;
  for (let i = k; i <= n; i += 1) sum += binomialPmf(n, i, p);
  return Math.min(1, Math.max(0, sum));
}

// ---------------------------------------------------------------------------
// Binomial confidence intervals: Wilson score & exact Clopper-Pearson
// ---------------------------------------------------------------------------

export interface WilsonCIResult {
  estimate: number;
  low: number;
  high: number;
  halfWidth: number;
  k: number;
  n: number;
  alpha: number;
}

export function wilsonCI(k: number, n: number, alpha = 0.05): WilsonCIResult {
  if (
    !Number.isInteger(n) ||
    n <= 0 ||
    !Number.isInteger(k) ||
    k < 0 ||
    k > n
  ) {
    throw new RangeError(`Invalid binomial counts k=${k}, n=${n}`);
  }
  const z = normalInv(1 - alpha / 2);
  const z2 = z * z;
  const p = k / n;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    estimate: p,
    low: k === 0 ? 0 : Math.max(0, center - half),
    high: k === n ? 1 : Math.min(1, center + half),
    halfWidth: half,
    k,
    n,
    alpha,
  };
}

export interface ClopperPearsonCIResult {
  estimate: number;
  low: number;
  high: number;
  width: number;
  k: number;
  n: number;
  alpha: number;
}

/** Exact two-sided Clopper-Pearson CI via bisection on the exact binomial tails. */
export function clopperPearsonCI(
  k: number,
  n: number,
  alpha = 0.05,
): ClopperPearsonCIResult {
  if (
    !Number.isInteger(n) ||
    n <= 0 ||
    !Number.isInteger(k) ||
    k < 0 ||
    k > n
  ) {
    throw new RangeError(`Invalid binomial counts k=${k}, n=${n}`);
  }
  const target = alpha / 2;
  let low = 0;
  if (k > 0) {
    let lo = 0;
    let hi = k / n;
    for (let iter = 0; iter < 80; iter += 1) {
      const mid = (lo + hi) / 2;
      if (binomialSf(n, k, mid) > target) hi = mid;
      else lo = mid;
    }
    low = (lo + hi) / 2;
  }
  let high = 1;
  if (k < n) {
    let lo = k / n;
    let hi = 1;
    for (let iter = 0; iter < 80; iter += 1) {
      const mid = (lo + hi) / 2;
      if (binomialCdf(n, k, mid) > target) lo = mid;
      else hi = mid;
    }
    high = (lo + hi) / 2;
  }
  return {
    estimate: k / n,
    low,
    high,
    width: high - low,
    k,
    n,
    alpha,
  };
}

export interface PairedDifferenceWilsonCI {
  delta: number;
  low: number;
  high: number;
  p1: number;
  p0: number;
  n: number;
  n11: number;
  n10: number;
  n01: number;
  n00: number;
  alpha: number;
}

/**
 * Newcombe (1998, Stat Med 17:2635) Method 10 Wilson-score confidence interval
 * for the difference of two paired binary proportions: delta = p1 - p0 = (n10 - n01) / n.
 *
 * Unlike naive Wald intervals (which collapse to a zero-width [0, 0] when
 * n10 = n01 = 0), Newcombe-Wilson preserves genuine small-n uncertainty near
 * 0% and 100% (e.g., 0/52 discordant pairs -> [-6.9pp, +6.9pp]).
 */
export function pairedDifferenceWilsonCI(
  { n11, n10, n01, n00 }: { n11: number; n10: number; n01: number; n00: number },
  alpha = 0.05,
): PairedDifferenceWilsonCI {
  if (
    !Number.isInteger(n11) ||
    !Number.isInteger(n10) ||
    !Number.isInteger(n01) ||
    !Number.isInteger(n00) ||
    n11 < 0 ||
    n10 < 0 ||
    n01 < 0 ||
    n00 < 0
  ) {
    throw new RangeError(
      `Invalid paired 2x2 counts n11=${n11}, n10=${n10}, n01=${n01}, n00=${n00}`,
    );
  }
  const n = n11 + n10 + n01 + n00;
  if (n <= 0) throw new RangeError("pairedDifferenceWilsonCI requires n > 0");
  const k1 = n11 + n10;
  const k0 = n11 + n01;
  const p1 = k1 / n;
  const p0 = k0 / n;
  const delta = p1 - p0;
  const w1 = wilsonCI(k1, n, alpha);
  const w0 = wilsonCI(k0, n, alpha);

  const denomProd = (n11 + n10) * (n01 + n00) * (n11 + n01) * (n10 + n00);
  let phi = 0;
  if (denomProd > 0) {
    const adMinusBc = n11 * n00 - n10 * n01;
    const adjusted =
      adMinusBc > 0 ? Math.max(0, adMinusBc - n / 2) : adMinusBc;
    phi = adjusted / Math.sqrt(denomProd);
  }

  const d1Low = p1 - w1.low;
  const d0High = w0.high - p0;
  const halfLow = Math.sqrt(
    Math.max(0, d1Low * d1Low - 2 * phi * d1Low * d0High + d0High * d0High),
  );

  const d1High = w1.high - p1;
  const d0Low = p0 - w0.low;
  const halfHigh = Math.sqrt(
    Math.max(0, d1High * d1High - 2 * phi * d1High * d0Low + d0Low * d0Low),
  );

  return {
    delta,
    low: Math.max(-1, delta - halfLow),
    high: Math.min(1, delta + halfHigh),
    p1,
    p0,
    n,
    n11,
    n10,
    n01,
    n00,
    alpha,
  };
}

// ---------------------------------------------------------------------------
// Statistical power & minimum sample sizes (independent & paired McNemar)
// ---------------------------------------------------------------------------

/**
 * Minimum n per arm for an independent two-proportion z-test (two-sided alpha, power 1-beta)
 * using Fleiss/Casagrande unpooled variance formula.
 */
export function minSampleSizeTwoProportion(
  p0: number,
  delta: number,
  alpha = 0.05,
  power = 0.8,
): number {
  const p1 = p0 + delta;
  if (!(p0 > 0 && p0 < 1 && p1 > 0 && p1 < 1 && delta !== 0)) {
    throw new RangeError(`Invalid proportions p0=${p0}, delta=${delta}`);
  }
  const zAlpha = normalInv(1 - alpha / 2);
  const zBeta = normalInv(power);
  const pBar = (p0 + p1) / 2;
  const num =
    zAlpha * Math.sqrt(2 * pBar * (1 - pBar)) +
    zBeta * Math.sqrt(p0 * (1 - p0) + p1 * (1 - p1));
  return Math.ceil((num * num) / (delta * delta));
}

/**
 * Minimum number of matched tasks n for paired McNemar's test (Connor 1987)
 * given baseline pass rate p0, effect size delta = p1 - p0 = p10 - p01,
 * and discordant rate pDisc = p10 + p01.
 */
export function minSampleSizePairedMcNemar(
  p0: number,
  delta: number,
  pDisc: number,
  alpha = 0.05,
  power = 0.8,
): number {
  const p1 = p0 + delta;
  if (delta === 0) throw new RangeError("delta must be non-zero");
  const maxDisc = Math.min(p0 + p1, 2 - p0 - p1);
  if (pDisc < Math.abs(delta) - 1e-12 || pDisc > maxDisc + 1e-12) {
    throw new RangeError(
      `Infeasible discordant rate pDisc=${pDisc} for p0=${p0}, delta=${delta} (bounds [${Math.abs(delta)}, ${maxDisc}])`,
    );
  }
  const zAlpha = normalInv(1 - alpha / 2);
  const zBeta = normalInv(power);
  const num =
    zAlpha * Math.sqrt(pDisc) +
    zBeta * Math.sqrt(Math.max(0, pDisc - delta * delta));
  return Math.ceil((num * num) / (delta * delta));
}

/**
 * Paired McNemar sample size parameterized by between-arm task correlation rho in [0, 1].
 * Also reports `maxFeasibleRho` (the Fréchet upper bound above which p01 < 0 is impossible
 * and `clamped` becomes true, reducing to the zero-regression floor).
 */
export function minSampleSizePairedByRho(
  p0: number,
  delta: number,
  rho = 0.5,
  alpha = 0.05,
  power = 0.8,
): { n: number; psi: number; clamped: boolean; maxFeasibleRho: number } {
  const p1 = p0 + delta;
  if (!(p0 > 0 && p0 < 1 && p1 >= 0 && p1 <= 1 && delta !== 0)) {
    throw new RangeError(`Invalid proportions p0=${p0}, delta=${delta}`);
  }
  const pLo = Math.min(p0, p1);
  const pHi = Math.max(p0, p1);
  const maxFeasibleRho =
    pLo > 0 && pHi < 1
      ? Math.sqrt((pLo * (1 - pHi)) / (pHi * (1 - pLo)))
      : 0;
  const rawPsi =
    p0 +
    p1 -
    2 * p0 * p1 -
    2 * rho * Math.sqrt(p0 * (1 - p0) * p1 * (1 - p1));
  const minPsi = Math.abs(delta);
  const maxPsi = Math.min(p0 + p1, 2 - p0 - p1);
  const clamped = rawPsi < minPsi - 1e-12;
  const psi = Math.min(maxPsi, Math.max(minPsi, rawPsi));
  const n = minSampleSizePairedMcNemar(p0, delta, psi, alpha, power);
  return { n, psi, clamped, maxFeasibleRho };
}

export interface McNemarResult {
  n10: number;
  n01: number;
  nDisc: number;
  pValue: number;
}

/**
 * Exact two-sided McNemar p-value from discordant counts:
 * n10 = candidate passed/preferred & baseline failed/not preferred;
 * n01 = baseline passed/preferred & candidate failed/not preferred.
 */
export function mcnemarExactTest(n10: number, n01: number): McNemarResult {
  if (!Number.isInteger(n10) || !Number.isInteger(n01) || n10 < 0 || n01 < 0) {
    throw new RangeError(`Invalid discordant counts n10=${n10}, n01=${n01}`);
  }
  const nDisc = n10 + n01;
  if (nDisc === 0) return { n10, n01, nDisc: 0, pValue: 1 };
  const k = Math.min(n10, n01);
  const pValue = Math.min(1, 2 * binomialCdf(nDisc, k, 0.5));
  return { n10, n01, nDisc, pValue };
}

/** Design effect DEFF = 1 + (m - 1) * icc for clustered tasks or repeated trials. */
export function designEffect(clusterSize: number, icc: number): number {
  if (clusterSize < 1 || icc < 0 || icc > 1) {
    throw new RangeError(`Invalid clusterSize=${clusterSize}, icc=${icc}`);
  }
  return 1 + (clusterSize - 1) * icc;
}

/**
 * Empirical Minimum Detectable Effect (MDE) at two-sided `alpha` and `power`
 * given an observed standard error `se` (e.g., clustered SE of a 4-way preference metric).
 */
export function minimumDetectableEffect(
  se: number,
  alpha = 0.05,
  power = 0.8,
): number {
  if (!Number.isFinite(se) || se < 0) {
    throw new RangeError(`Invalid se=${se}`);
  }
  return (normalInv(1 - alpha / 2) + normalInv(power)) * se;
}

/**
 * Required matched positions `n` for a 4-way pairwise preference comparison
 * (consistent A win, consistent B win, genuine tie, order-flip split) given
 * target net preference delta `delta`, observed discordant rate `pDisc = (n10 + n01)/n`,
 * and clustering design effect `deff = (seClustered / seNaive)^2`.
 */
export function minSampleSizePairedPreference({
  delta,
  pDisc,
  deff = 1,
  alpha = 0.05,
  power = 0.8,
}: {
  delta: number;
  pDisc: number;
  deff?: number;
  alpha?: number;
  power?: number;
}): number {
  if (!(delta > 0 && delta < 1)) {
    throw new RangeError(`Invalid target preference delta=${delta}`);
  }
  if (!(deff >= 1)) {
    throw new RangeError(`Invalid deff=${deff}`);
  }
  const effectiveDisc = Math.min(1, Math.max(delta, pDisc));
  const zAlpha = normalInv(1 - alpha / 2);
  const zBeta = normalInv(power);
  const num =
    zAlpha * Math.sqrt(effectiveDisc) +
    zBeta * Math.sqrt(Math.max(0, effectiveDisc - delta * delta));
  const nUnclustered = Math.ceil((num * num) / (delta * delta));
  return Math.ceil(nUnclustered * deff);
}

export interface ClusteredSummaryResult {
  nObservations: number;
  nClusters: number;
  mean: number;
  seNaive: number;
  seClustered: number;
  inflationFactor: number;
  ciLow: number;
  ciHigh: number;
  alpha: number;
}

/**
 * Paired & clustered standard error per Evan Miller / Anthropic (Nov 2024):
 * Given an array of clusters, where each cluster is an array of paired differences d_i = y_cand - y_base
 * (or single-arm scores), computes mean, naive SE, clustered SE, and 95% normal CI.
 */
export function clusteredSummary(
  clusters: number[][],
  alpha = 0.05,
): ClusteredSummaryResult {
  const flat: number[] = [];
  const validClusters = clusters.filter(
    (c) => Array.isArray(c) && c.length > 0,
  );
  if (validClusters.length === 0) {
    throw new RangeError(
      "clusteredSummary requires at least one non-empty cluster",
    );
  }
  for (const c of validClusters) {
    for (const x of c) flat.push(x);
  }
  const N = flat.length;
  const mean = flat.reduce((a, b) => a + b, 0) / N;

  const varNaive =
    N > 1 ? flat.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (N - 1) : 0;
  const seNaive = Math.sqrt(varNaive / N);

  const G = validClusters.length;
  let seClustered = seNaive;
  if (G > 1) {
    let sumSqClusterResiduals = 0;
    for (const c of validClusters) {
      const residSum = c.reduce((acc, x) => acc + (x - mean), 0);
      sumSqClusterResiduals += residSum * residSum;
    }
    const varClustered = (G / (G - 1)) * (sumSqClusterResiduals / (N * N));
    seClustered = Math.sqrt(varClustered);
  }

  const z = normalInv(1 - alpha / 2);
  return {
    nObservations: N,
    nClusters: G,
    mean,
    seNaive,
    seClustered,
    inflationFactor: seNaive > 0 ? seClustered / seNaive : 1,
    ciLow: mean - z * seClustered,
    ciHigh: mean + z * seClustered,
    alpha,
  };
}

// ---------------------------------------------------------------------------
// Reliability estimators: unbiased pass@k (Chen et al.) and pass^k (Yao et al.)
// ---------------------------------------------------------------------------

/**
 * Unbiased estimator of pass@k (Chen et al. 2021, Codex):
 * 1 - C(n - c, k) / C(n, k)
 */
export function passAtK(n: number, c: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(c) || !Number.isInteger(k)) {
    throw new RangeError("n, c, k must be integers");
  }
  if (n <= 0 || c < 0 || c > n || k < 1 || k > n) {
    throw new RangeError(`Invalid pass@k params n=${n}, c=${c}, k=${k}`);
  }
  if (n - c < k) return 1;
  return 1 - Math.exp(logChoose(n - c, k) - logChoose(n, k));
}

/**
 * Unbiased estimator of pass^k (probability all k independent attempts succeed,
 * Yao et al. 2024 tau-bench): C(c, k) / C(n, k).
 */
export function passPowerK(n: number, c: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(c) || !Number.isInteger(k)) {
    throw new RangeError("n, c, k must be integers");
  }
  if (n <= 0 || c < 0 || c > n || k < 1 || k > n) {
    throw new RangeError(`Invalid pass^k params n=${n}, c=${c}, k=${k}`);
  }
  if (c < k) return 0;
  return Math.exp(logChoose(c, k) - logChoose(n, k));
}

/**
 * Aggregate mean unbiased pass@k and pass^k across a bank of tasks, where each
 * task ran `n` trials with `c` passes.
 */
export function aggregatePassK(
  tasks: { n: number; c: number }[],
  k: number,
): { passAt1: number; passAtK: number; passPowerK: number; nTasks: number } {
  if (tasks.length === 0) {
    throw new RangeError("aggregatePassK requires at least one task");
  }
  let sumAt1 = 0;
  let sumAtK = 0;
  let sumPowK = 0;
  for (const t of tasks) {
    sumAt1 += passAtK(t.n, t.c, 1);
    sumAtK += passAtK(t.n, t.c, k);
    sumPowK += passPowerK(t.n, t.c, k);
  }
  return {
    passAt1: sumAt1 / tasks.length,
    passAtK: sumAtK / tasks.length,
    passPowerK: sumPowK / tasks.length,
    nTasks: tasks.length,
  };
}

// ---------------------------------------------------------------------------
// Swapped-order consistency & position bias diagnostics
// ---------------------------------------------------------------------------

export interface SwappedLook {
  /** Which candidate was shown in slot A (first). */
  first: string;
  /** Which candidate won this look, or "tie". */
  better: string;
}

export interface SwappedOrderStats {
  total: number;
  consistent: number;
  inconsistent: number;
  consistencyRate: number;
  consistencyCI: WilsonCIResult;
  consistentWins: Record<string, number>;
  genuineTies: number;
  /** Pairs where the judge favored whichever reply was shown in slot A (first) both times. */
  firstPositionBias: number;
  /** Pairs where the judge favored whichever reply was shown in slot B (second) both times. */
  secondPositionBias: number;
  /** Pairs where one look was a tie and the swapped look picked a winner. */
  tieToWinFlips: number;
}

/**
 * Analyze two-look swapped-order pairwise judgments.
 * Strictly separates genuine ties (tie in both orders) from order-flip splits
 * (`inconclusive`), and tracks Slot-A (primacy) vs Slot-B (recency) position bias.
 */
export function swappedOrderStats(
  pairs: { looks: SwappedLook[] }[],
  alpha = 0.05,
): SwappedOrderStats {
  if (pairs.length === 0) {
    throw new RangeError("swappedOrderStats requires at least one judged pair");
  }
  let consistent = 0;
  let genuineTies = 0;
  let firstPositionBias = 0;
  let secondPositionBias = 0;
  let tieToWinFlips = 0;
  const consistentWins: Record<string, number> = {};

  for (const p of pairs) {
    if (p.looks.length !== 2) {
      throw new RangeError(
        `Each swapped pair must have exactly 2 looks, got ${p.looks.length}`,
      );
    }
    const [l0, l1] = p.looks;
    if (l0.better === l1.better) {
      consistent += 1;
      if (l0.better === "tie") genuineTies += 1;
      else consistentWins[l0.better] = (consistentWins[l0.better] ?? 0) + 1;
    } else if (l0.better === "tie" || l1.better === "tie") {
      tieToWinFlips += 1;
    } else {
      const l0PickedFirst = l0.better === l0.first;
      const l1PickedFirst = l1.better === l1.first;
      if (l0PickedFirst && l1PickedFirst) firstPositionBias += 1;
      else if (!l0PickedFirst && !l1PickedFirst) secondPositionBias += 1;
    }
  }

  const total = pairs.length;
  return {
    total,
    consistent,
    inconsistent: total - consistent,
    consistencyRate: consistent / total,
    consistencyCI: wilsonCI(consistent, total, alpha),
    consistentWins,
    genuineTies,
    firstPositionBias,
    secondPositionBias,
    tieToWinFlips,
  };
}

// ---------------------------------------------------------------------------
// Judge calibration: Cohen's kappa, TPR/TNR, Rogan-Gladen, attenuation
// ---------------------------------------------------------------------------

export function judgeCalibrationMetrics(
  { tp, fp, tn, fn }: { tp: number; fp: number; tn: number; fn: number },
  alpha = 0.05,
) {
  const n = tp + fp + tn + fn;
  if (n <= 0) throw new RangeError("Confusion matrix must have n > 0");
  const po = (tp + tn) / n;
  const pJudgePos = (tp + fp) / n;
  const pHumanPos = (tp + fn) / n;
  const pe = pJudgePos * pHumanPos + (1 - pJudgePos) * (1 - pHumanPos);
  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);

  const tpr = tp + fn > 0 ? tp / (tp + fn) : null;
  const tnr = tn + fp > 0 ? tn / (tn + fp) : null;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  const youdenJ = tpr !== null && tnr !== null ? tpr + tnr - 1 : null;

  return {
    n,
    tp,
    fp,
    tn,
    fn,
    agreement: po,
    kappa,
    precision,
    tpr,
    tnr,
    tprCI: tp + fn > 0 ? clopperPearsonCI(tp, tp + fn, alpha) : null,
    tnrCI: tn + fp > 0 ? clopperPearsonCI(tn, tn + fp, alpha) : null,
    youdenJ,
  };
}

export function roganGladenAdjust(pObs: number, tpr: number, tnr: number) {
  const j = tpr + tnr - 1;
  if (j <= 0) {
    throw new RangeError(
      `Uninformative or inverted judge: TPR + TNR - 1 = ${j} <= 0`,
    );
  }
  const raw = (pObs + tnr - 1) / j;
  return {
    pObserved: pObs,
    pAdjusted: Math.min(1, Math.max(0, raw)),
    pAdjustedUnclamped: raw,
    youdenJ: j,
    attenuationFactor: j,
    sampleSizeMultiplier: 1 / (j * j),
  };
}

export function roganGladenCI({
  pObs,
  nTest,
  tpr,
  tnr,
  m0,
  m1,
  alpha = 0.05,
}: {
  pObs: number;
  nTest: number;
  tpr: number;
  tnr: number;
  m0: number;
  m1: number;
  alpha?: number;
}) {
  const adj = roganGladenAdjust(pObs, tpr, tnr);
  const theta = adj.pAdjusted;
  const j2 = adj.youdenJ * adj.youdenJ;
  const varTest = (pObs * (1 - pObs)) / nTest / j2;
  const varCal0 =
    m0 > 0 ? (((1 - theta) ** 2) * (tnr * (1 - tnr))) / m0 / j2 : 0;
  const varCal1 = m1 > 0 ? ((theta ** 2) * (tpr * (1 - tpr))) / m1 / j2 : 0;
  const varCal = varCal0 + varCal1;
  const totalVar = varTest + varCal;
  const se = Math.sqrt(totalVar);
  const z = normalInv(1 - alpha / 2);
  return {
    ...adj,
    se,
    halfWidth: z * se,
    ciLow: Math.max(0, theta - z * se),
    ciHigh: Math.min(1, theta + z * se),
    calibrationVarianceShare: totalVar > 0 ? varCal / totalVar : 0,
  };
}

// ---------------------------------------------------------------------------
// Multiplicity correction & explicit Power Verdict Badge classifier
// ---------------------------------------------------------------------------

/** Holm-Bonferroni step-down adjusted p-values (preserves original index order). */
export function holmBonferroni(pValues: number[]): number[] {
  const m = pValues.length;
  const indexed = pValues
    .map((p, idx) => ({ p, idx }))
    .sort((a, b) => a.p - b.p);
  const adjusted = new Array<number>(m);
  let runningMax = 0;
  for (let i = 0; i < m; i += 1) {
    const val = Math.min(1, indexed[i].p * (m - i));
    runningMax = Math.max(runningMax, val);
    adjusted[indexed[i].idx] = runningMax;
  }
  return adjusted;
}

export type PowerVerdictStatus =
  | "POWERED_BETTER"
  | "POWERED_WORSE"
  | "NON_INFERIOR"
  | "INCONCLUSIVE"
  | "UNDERPOWERED"
  | "INVALID";

export interface PowerVerdict {
  status: PowerVerdictStatus;
  powered: boolean;
  badge: string;
  reason: string;
}

/**
 * Explicit Power Verdict Badge classifier matching supercortex's Frontier Eval Standard.
 * Prevents small-sample fluctuations from ever being overstated as significant wins.
 *
 * When an exact paired `pValue` (e.g., exact McNemar) is also supplied, a win or
 * regression requires BOTH the confidence interval to exclude zero AND `pValue < alpha`.
 */
export function classifyEvalPower({
  nTasks,
  minTasksRequired,
  delta,
  ciLow,
  ciHigh,
  minMeaningfulDelta = 0.05,
  validRun = true,
  pValue,
  alpha = 0.05,
}: {
  nTasks: number;
  minTasksRequired: number;
  delta: number;
  ciLow: number;
  ciHigh: number;
  minMeaningfulDelta?: number;
  validRun?: boolean;
  pValue?: number;
  alpha?: number;
}): PowerVerdict {
  if (!validRun || !Number.isFinite(nTasks) || nTasks <= 0) {
    return {
      status: "INVALID",
      powered: false,
      badge: "INVALID",
      reason: "Missing or invalid observations; cannot grade.",
    };
  }
  if (nTasks < minTasksRequired) {
    return {
      status: "UNDERPOWERED",
      powered: false,
      badge: `UNDERPOWERED (${nTasks}/${minTasksRequired} tasks)`,
      reason: `Sample size n=${nTasks} is below the required n=${minTasksRequired} to detect ${Math.round(minMeaningfulDelta * 100)}pp at 80% power.`,
    };
  }
  const exactAllows = pValue === undefined || pValue < alpha;
  if (ciLow > 0 && exactAllows) {
    return {
      status: "POWERED_BETTER",
      powered: true,
      badge: "POWERED_BETTER",
      reason: `95% CI [${(ciLow * 100).toFixed(1)}pp, ${(ciHigh * 100).toFixed(1)}pp] excludes zero${pValue !== undefined ? ` (exact McNemar p=${pValue.toFixed(4)})` : ""}.`,
    };
  }
  if (ciHigh < 0 && exactAllows) {
    return {
      status: "POWERED_WORSE",
      powered: true,
      badge: "POWERED_WORSE",
      reason: `95% CI [${(ciLow * 100).toFixed(1)}pp, ${(ciHigh * 100).toFixed(1)}pp] lies strictly below zero${pValue !== undefined ? ` (exact McNemar p=${pValue.toFixed(4)})` : ""}.`,
    };
  }
  if (ciLow >= -minMeaningfulDelta && ciHigh <= minMeaningfulDelta) {
    return {
      status: "NON_INFERIOR",
      powered: true,
      badge: "NON_INFERIOR",
      reason: `95% CI [${(ciLow * 100).toFixed(1)}pp, ${(ciHigh * 100).toFixed(1)}pp] falls entirely within ±${Math.round(minMeaningfulDelta * 100)}pp equivalence band.`,
    };
  }
  return {
    status: "INCONCLUSIVE",
    powered: true,
    badge: "INCONCLUSIVE",
    reason: `95% CI [${(ciLow * 100).toFixed(1)}pp, ${(ciHigh * 100).toFixed(1)}pp] spans zero${pValue !== undefined ? ` (exact McNemar p=${pValue.toFixed(4)})` : ""} and exceeds ±${Math.round(minMeaningfulDelta * 100)}pp (observed Δ=${(delta * 100).toFixed(1)}pp).`,
  };
}

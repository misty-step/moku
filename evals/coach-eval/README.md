# Moku Statistically Powered Go Coach Evaluation Suite

Which language model should speak for Moku? This self-contained evaluation package runs the production coach (`src/coach.ts`, unchanged) against a curated bank of **≥50 real KataGo-analyzed Go positions** across **9×9, 13×13, and 19×19** boards, enforces **non-compensatory zero-fabrication hard vetoes**, evaluates blind swapped-order pedagogical quality, and computes honest **Power Verdict Badges** using a zero-dependency statistical kernel matching Misty Step's Frontier Eval Standard (`misty-step/supercortex` `evals/eval-stats/stats.mjs`).

## CLI Commands

All validation, statistical analysis, report generation, and unit tests run **completely offline** without needing KataGo or `OPENROUTER_API_KEY`:

```sh
# 1. Deterministic unit tests (stats kernel, hard vetoes, grading, >=50-position bank legality)
npm run test:evals

# 2. Validate the curated position bank (>=50 legal Go positions, board sizes, categories, controls)
npm run eval:validate
npx tsx evals/coach-eval/run.ts validate --json

# 3. Inspect statistical summary, exact McNemar p-values, Wilson CIs, pass^k, and Power Verdict Badges
npm run eval:stats
npx tsx evals/coach-eval/run.ts stats --json

# 4. Rebuild docs/coach-eval-report.md and evals/coach-eval/results/summary.json from saved results
npm run eval:report

# 5. Run live OpenRouter benchmark (resumable by default; honors --max-spend budget guard)
OPENROUTER_API_KEY=... npm run eval:coach
OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts --fresh --max-spend 5.00
OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts recheck report
```

To regenerate or expand positions against a live local KataGo 1.19.0 container:

```sh
docker build -t moku-katago container
docker run -d -p 127.0.0.1:18080:8080 moku-katago
npx tsx evals/coach-eval/curate.ts
```

## Package Layout

- `evals/evals.yaml` — Misty Step Per-Project Evals manifest (`schema: misty-evals-manifest/v1`).
- `evals/coach-eval/stats.ts` — Zero-dependency statistical kernel: Wilson & exact Clopper-Pearson binomial CIs, Fleiss unpaired & Connor paired McNemar power sizing, exact two-sided McNemar test, Evan Miller clustered SEs & DEFF, unbiased `pass@k` & `pass^k`, swapped-order bias consistency, Rogan-Gladen calibration adjustment, Holm-Bonferroni correction, and Power Verdict Badges.
- `evals/coach-eval/grading.ts` — Non-compensatory zero-fabrication hard veto engine (`fabricated_coordinate`, `ungrounded_winrate`, `ungrounded_score`, `missing_katago_read`, `unusable_response`), silence/intervention control grading, position-bank structural & legal-Go replay validator, and full statistical comparison aggregator.
- `evals/coach-eval/run.ts` — Resumable, budget-capped benchmark runner, judge, offline stats CLI, and `docs/coach-eval-report.md` generator.
- `evals/coach-eval/curate.ts` / `precompute.ts` — Reproducible KataGo 1.19.0 position curation scripts (`visits: 80`, `ownership: true`).
- `evals/coach-eval/positions/` — 52 curated real Go positions across 9×9, 13×13, and 19×19 covering `opening`, `fighting`, `life-and-death`, `endgame`, `beginner-coaching`, and `silence-control` scenarios.
- `evals/coach-eval/results/` — Stored `answers.json`, `judged.json`, and `summary.json` (`eval-run/v1`).

## Non-Compensatory Hard Veto & Power Verdict Badges

1. **Zero-Fabrication Hard Veto (Non-Compensatory):** Every usable reply is checked mechanically by `src/grounding.ts` and `evals/coach-eval/grading.ts`. Any fabricated board coordinate, ungrounded winrate/percentage claim, ungrounded point margin, or speech without calling `get_katago_reading` triggers a fabrication hard veto—never averaged away by pedagogical clarity scores. Transport/provider timeouts (`unreachable`, empty response) are tracked separately under Availability and End-to-End Reliability (`pass^k`), never mislabeled as fabrications.
2. **Swapped-Order Bias Consistency:** Blind pairwise judging (`anthropic/claude-opus-5.5`) evaluates every non-identical pair in both A/B and B/A order. A win counts only on order consensus; order-flip splits are tracked explicitly as `inconclusive` (never conflated with genuine ties) alongside primacy vs. recency position bias counts.
3. **Production Reliability (`pass^k`) & Unambiguous Controls:** Each model runs `k = 2` attempts per position. `pass^k` reports the unbiased probability that all `k` attempts pass zero-fabrication, availability, and clear silence/intervention controls. Every `silent` control is validated to have `<= 0.5` points lost and `<= 3%` winrate difference.
4. **Honest Power Verdict Badges & Explicit Equivalence Margins:** Non-inferiority margins are explicit (**±5.0pp** for Zero-Fabrication and Control Reliability; **±10.0pp** for Pedagogical Clarity), and 4-way blind preference power is computed from its actual observed discordant rate and clustering DEFF (never borrowing binary pass-rate sizing):
   - `POWERED_BETTER` — `n >= min_tasks_required`, 95% paired CI strictly above 0, and exact two-sided McNemar `p < 0.05`.
   - `POWERED_WORSE` — `n >= min_tasks_required`, 95% paired CI strictly below 0, and exact two-sided McNemar `p < 0.05`.
   - `NON_INFERIOR` — `n >= min_tasks_required` and 95% paired CI falls entirely inside the stated `±margin` equivalence band.
   - `INCONCLUSIVE` — `n >= min_tasks_required`, 95% CI spans 0 (or exact McNemar `p >= 0.05`) and exceeds the equivalence margin.
   - `UNDERPOWERED` — `n < min_tasks_required` (including 4-way clustered preference when `n` is below the Connor + DEFF sample size needed for the target Δ, and all sub-slices).

## Decision Rule

Fixed in advance:
- Baseline: `google/gemini-helium` (faster and ~2.5× lower cost per turn).
- Challenger: `google/gemini-4-neon`.
- **Helium stays default** unless Neon shows zero hard-veto regression AND achieves `POWERED_BETTER` on blind teaching quality (or beats Helium with `POWERED_BETTER` on the zero-fabrication hard veto gate).
- Budget cap: `$5.00` per full run (`--max-spend` configurable).

# Statistically Powered Go Coach Evaluation Suite

1. I can judge the coaching decision from reproducible evidence, see a real example and inspect the tradeoff and raw readings.

## Requirements

- **Expand to at least 50 curated real Go positions:** Cover 9×9, 13×13, and 19×19 boards across opening, fighting, life-and-death, endgame, and beginner-to-kyu coaching scenarios, including clear controls where silence or concise intervention is optimal.
- **Honest statistical verdict badges:** Report exact McNemar paired p-values, Wilson score confidence intervals, swapped-order bias consistency, `pass^k` production reliability, and an explicit Power Verdict Badge (`POWERED_BETTER`, `POWERED_WORSE`, `NON_INFERIOR`, `INCONCLUSIVE`, or `UNDERPOWERED`) so small-sample fluctuations are never overstated.
- **Zero-fabrication hard veto:** Keep coordinate/move fabrication and ungrounded winrate claims as non-compensatory hard vetoes separate from pedagogical clarity scores.
- **Self-contained, reproducible evaluation package:** Keep the eval suite cleanly co-located inside Moku's `evals/` folder with documented CLI commands and deterministic unit tests for all statistical and grading checks.

Retain the original 25 SGF positions with KataGo top-five readings and three-game
history in the expanded benchmark. Compare Gemini Helium with Gemini 4 Neon on
grounding, teaching, latency and cost, using blind swapped-order Opus 5.5 grading.
Choose Helium on equal quality, otherwise the stronger tradeoff. Never route player
coaching to Haiku or Sonnet. Keep calibration and uncertainty explicit. Link the human
report from Settings at /docs/coach-eval-report, with the Markdown evidence at
/docs/coach-eval-report.md. Lead with a decision and example. Let the owner open
per-position transcripts.

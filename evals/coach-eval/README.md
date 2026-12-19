# Coach model benchmark

Which language model should speak for Moku? This harness runs the production
coach (`src/coach.ts`, unchanged) with each candidate model on 25 fixed
positions and reports accuracy against KataGo, blind teaching quality, latency
and cost. The result is `docs/coach-eval-report.md`.

```sh
OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts          # answers, judge, report
OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts report   # rebuild the report only
```

A full run takes a few minutes and about two US dollars. It needs no KataGo:
`positions/` holds each position's SGF, the engine's reading and the player's
three earlier games. `precompute.ts` rebuilds them from a running engine
container (about an hour on four cores) and produces different games each time.

## What is measured

1. **Accuracy (deterministic).** `src/grounding.ts`, the same check production
   applies to every reply: each board point named must be a stone on the board
   or in the engine's lines, and each score or win chance quoted must be one the
   tools returned. `tests/coach.test.ts` proves the check on a faithful control
   and on planted inventions.
2. **Teaching quality (blind).** `anthropic/claude-opus-5.5` compares the two
   models' replies as A and B, then again swapped. Only a preference that
   survives the swap counts. The judge is itself tested on planted bad replies.
3. **Latency and cost** per coaching turn, as billed.

## The decision rule

Fixed before any model was run:

- Candidates: `google/gemini-helium` and `google/gemini-4-neon`.
- **Helium is the default** (it is half the list price and faster) **unless
  Neon is clearly better**: preferred by the blind judge in at least five more
  positions than Helium out of 25, or inventing a move or figure in at least
  three fewer of its 50 attempts.
- Two attempts per model per position; every attempt is counted.
- Budget: stop and report if a run would pass five US dollars.

## Runs

Every full run is listed here; the report shows the latest.

| Date       | Coach instructions                                                                                                                               | Judge preferred Helium / Neon / tie | Invented, Helium / Neon | Default |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- | ----------------------- | ------- |
| 2026-12-19 | Speech line described as "two short sentences at most" (replies ran to 193 characters and overflowed short windows)                              | 5 / 6 / 14                          | 1 / 0                   | Helium  |
| 2026-12-19 | Speech line described as "room for about twenty words" (a cold reviewer then read "Try E5" as advice for the next move, after E5 had been taken) | 9 / 6 / 10                          | 1 / 0                   | Helium  |
| 2026-12-19 | As shipped: the coach is also told its words arrive after the opponent's reply, so it speaks of the move as past                                 | 10 / 4 / 11                         | 1 / 0                   | Helium  |

## What it cannot tell you

There are no human labels behind the quality judgment, the players are
KataGo's human-style network rather than people, and 25 positions cannot
separate models that are close. The report says so where it matters.

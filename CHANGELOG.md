# Changelog

## Unreleased

- Reviewing the pass that ended a game now reports the result it produced instead of an engine estimate of the position, and Ask Moku says what passing would settle whenever the other side has just passed.

## 2.0.0

Moku now plays and teaches with a real Go engine, says only what is worth
saying, and your rank and games can follow you between devices.

- Replaced the hand-written tactical player with KataGo 1.19.0 (b18c384nbt and the human-style b18c384nbt-humanv0 network) in a Cloudflare Container behind an `Engine` Durable Object. Deleted the heuristic in `src/teacher.ts` and the old strength model.
- Ranks now run 30 kyu to 9 dan on an adaptive staircase that settles with Moku winning about 62%; Moku plays one stone above the player.
- Hints, "See why" and review show engine candidates, the line behind each, win chance, score and a territory estimate. Coaching lines are built from the measured loss of the move just played.
- Added Moku's voice (Silent, Key moments, Coach) and removed every stock line.
- Added D1 accounts: device linking by one-time code, last-writer-wins game sync, shared seats in friend games, and Clerk session verification that activates when `CLERK_PUBLISHABLE_KEY` is set.
- Added same-origin product events to PostHog tagged `project: "moku"`, and error reporting to PostHog and, with `SENTRY_DSN`, Sentry.
- Redrew the mark and the Moku character, rebuilt the Score and Games drawers, added four boards and five rooms, and show scores with ½.
- Added an optional OpenRouter translator for engine facts, active when `OPENROUTER_API_KEY` is bound. It runs without model reasoning so the reply fits its allowance, and reports its own failures.
- Engine calls are rate-limited per browser and positions are replay-validated before analysis.
- Translator spend is fenced: stored lessons are reused, new ones are limited per visitor and per day (`COACH_DAILY_CALLS`), and `/api/coach/usage` plus `coach_explained` events show use and cost.
- `POST /api/events` answers with each destination's status, `/api/health` lists bound optional services, and a device code can travel as a link.
- The chosen line is drawn whole on the board, ahead of other candidates' letters. Your progress shows the record behind the rank. Signal deliveries are logged by the Worker.

## 1.0.0

Play Go with Moku or a friend, explore a different move without changing your
game, and practice captures from the games you finish.

- Added a responsive tactile board, four finishes, system theme, Web Audio and install manifest.
- Implemented area scoring, positional superko, adaptive tactical play, local history and puzzles.
- Added Cloudflare match storage, browser seats, turn clocks and revision health.
- Moku answers a pass with a stone while points are still open, and agrees to count only on a settled board.
- Kept header and dock icon targets at 44px on phones; gave black stones a readable edge on Basalt.

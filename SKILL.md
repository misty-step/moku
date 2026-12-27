---
name: moku
description: Change and verify Moku’s Go board, KataGo play, scoring, coaching and accounts.
---

# Moku

Players come to the board to play, not to manage a subscription. Make the
next legal action and the reason for a result visible before offering advice.

- **Where things live.** `src/main.tsx` holds the current game and nothing it
  can hand on. `geometry.ts` owns points, stars, margins and nearest-point
  aiming; `scoring.ts` owns dead, unsettled and disputed chains; `useMoku.ts`
  Moku's replies; `useAsk.ts` reads and questions; `bank.ts` the verified
  puzzles (add JSON to `data/puzzles/`, not code). One place each: extend it,
  don't recompute it in a view. `landscape.css` is imported last on purpose.
- **Rules and engine.** Cloudflare routes in `src/worker.ts`. Replay move lists through `go.ts` (9/13/19, positional
  superko, no suicide, −1 passes). `kata.ts` builds queries and chooses moves.
  The Engine Durable Object boots the CPU KataGo container with the main and
  human networks. No simulated moves, ownership or coach text.
- **Two passes.** Solo and Pass & Play enter Scoring, not history as a win.
  `/api/moku/score` reads the position before the pair with ownership enabled.
  In `scoring.ts`, only mark a whole chain whose mean favours the opponent by
  more than 0.5. Missing or invalid reading → explicit manual count, no guesses.
  Score a copy: surviving stones + surrounded empties, White +6½; shared
  points stay neutral. Pending reads cannot finish. Solo disputes require
  reset or resume; local players decide together. Resume retracts the pair;
  acceptance persists the marks, not a mutilated board. Online Match games
  still count immediately. Keep record, review, sync and rank in agreement.
- **Layout.** Follow [the design contract](intent/design/contract.md). Keep the read beside the board from
  640px, the count from 820px, both on a phone turned on its side; stack on
  upright phones. Check 390, 640–720 (split view), 960–1180, 1280–1440 and
  844×390. System follows live OS light/dark changes.
- **Coach truth.** Lines go to the model marked Black or White. `grounding.ts`
  refuses unknown points, figures and any move given to the wrong player; show
  nothing before the whole reply passes. A follow-up reuses the line on screen.
- **Cost boundary.** Play, scoring and KataGo reads stay free. Only uncached
  coaching goes through the decision guard before Helium. Check D1 under a
  browser/account claim through consumption; release on error. Six requests
  per minute. Three trial replies; Pro $5 (40/day, 400/month), Master $15
  (150/day, 1800/month). Every move steps down at 80% or 2M tokens/month.
  Render server status; silence costs tokens but not a reply. Never infer
  paid access from a seat. Existing subscriptions use Stripe Portal.
- **Privacy.** Better Auth sessions own D1 games and placement checkpoints.
  Keep guest storage separate across account changes; derive rank from the
  checkpoint and later ranked games. Use closed-list signals, never secrets,
  prompts or sign-in links. Mark automated browsers MistyStep-QA/1.0.
- **Verify.** Node 24, Docker, Chrome: `npm ci`, `npm test`, `npm run build`,
  `npm run preview`. On a disposable preview run `npm run test:engine`, `npm run test:play`,
  `npx tsx tests/scoring-browser.ts`, `npx tsx tests/laptop.ts`, and the
  README browser and legal checks. Confirm A8 dead, E5 neutral, dispute,
  resume, accept, outage and account sync. Require fresh blind review.
  Deploy only reviewed master. Compare live `/api/health` version and SHA
  to the release, then play and count on https://moku.mistystep.io.

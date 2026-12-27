# Changelog

## 0.17.1

- Rank totals now start at your latest placement. Older results show the rank
  change earned at the time. Switching devices keeps old puzzle badges without
  scoring a later attempt as your first.
- Personal key instructions list only the records you chose to share. Moku
  explains which access KataGo analysis needs and how to keep a passkey account.
- Moku checks sign-in status before counting a visit and accepts only known
  values in product events.

## 0.17.0

Puzzles now holds 1,061 positions checked by KataGo, up from 238, with a rank ladder to
climb: Beginner 17, 25 kyu 167, 15 kyu 281, 10 kyu 339, 5 kyu 179, 1 kyu 61 and 3 dan and
up 17. Rank, board and theme work together, and the list turns in pages. When
a tempting move costs points rather than the game, Moku says how many.

- 1,044 puzzles come from the v5 file (9 × 9: 359, 13 × 13: 441, 19 × 19: 244) and
  17 from `beginner.json`, which is now the ladder's first rung. The bank is still
  a separate download, fetched when Puzzles opens, and **Try again** fetches it
  again after a dropped connection.
- A puzzle qualifies on winning chances or, on 13 × 13 and 19 × 19, on points.
  `tests/bank.test.ts` checks every puzzle against both gates, and against the
  rules, with positional superko.
- Many puzzles kept from 0.16.0 have a new rank: the v5 file grades by how soon
  KataGo settles on the answer. Solved badges are kept.

## 0.16.0

On a phone, Moku's coaching is no longer cut off: the board stays in view and
every follow-up, the question box and your replies left are there to tap. New
players get puzzles at their level, each with a number and a goal such as
“Capture 2 white stones at D4”. Friends who open an invite see “Joining…” until their
colour is known.

- Puzzle ranks are measured with KataGo's human-style network. “10 kyu” had been
  a default on 208 of 221 puzzles. `scripts/puzzles.ts` grades files, names goals
  and makes beginner puzzles.
- Whenever the board shows stones nobody has played, in a follow-up or a line you
  step through, it says “Practice · Game unchanged”, takes no move and offers
  **Back to game**. Asking for a hint there leaves the line and shows the hint.
- `/api/moku/explain` was read to its end, but Chrome on HTTP/3 still logged about
  half of those streams as `ERR_ABORTED`. A cloned body drained by the browser
  closes cleanly.
- 44px coach controls and links on phones; side sheets span the full width;
  Settings fits one phone screen. Lessons 1 and 5 have boards to try.
- The coach test results open with what was tested, not an operator's verdict.

## 0.15.0

Puzzles are now 221 positions checked by KataGo, on 9 × 9, 13 × 13 and 19 × 19.
Pick a size, a rank and a theme. Play a tempting wrong move and Moku plays out
the reply that punishes it. Solved puzzles keep their badge, and a finished set
says so. New game is always on the board. Moku no longer promises a count that
hasn’t started, and its hints never offer you the other side’s move.

- **Version numbers start again at 0.** Releases up to 2.14.0 were numbered as if
  Moku were a settled, stable product. It isn’t yet, so 2.14 is now read as 0.14
  and this release is 0.15.0. Moku stays on 0.x until it earns 1.0. Old tags stay
  where they are.
- `src/bank.ts` loads every file in `data/puzzles/` on demand; new drops from
  `scripts/generate_moku_puzzles_katago.py` need no code. Tests replay every line.
- Puzzles left the game shell: `Puzzles.tsx` is the list, `PuzzleTable.tsx` one
  puzzle. Each has an address, and closing it returns to the list.
- Coach: lines are marked Black or White for the model, `wrongSides` refuses any
  reply that gives a move to the wrong player, and nothing is shown before the
  whole reply has passed. When it fails twice, only KataGo’s line is shown.
- “Best reply?” reuses the line already on screen instead of searching again.

## 2.14.0

Ready for Go club. Show a friend the “Scan to play me” code, or send them a
link, and they are at your board with no account. Moku now names one better
move everywhere, and its coach is told what was captured, put in atari or
locked by ko. Free warnings point out atari, captures and ko. A hint is one
move and one reason. Choose your colour, handicap and komi, or state your rank
up to 9 dan. On wide screens the board is bigger and stays put from the first
stone to the count.

- Invite sheet with QR, direct `?join=` link, share and copy; link preview tags.
- One canonical 80-visit KataGo query per position, remembered by the engine,
  shared by Ask Moku, hints, review and the coach. Saved coach lessons are keyed
  by the recommended move. Score sheet and habits no longer name a move from a
  different search.
- `src/tactics.ts`: captures, saves, atari, ko and real contact from the rules,
  sent to the coach and used for free cues and the hint's reason.
- Handicap 2–9, komi ½/6½/7½ and colour against Moku or a friend. Handicap and
  changed-komi games are unranked. D1 migration 0010 widens stated ranks.
- Pass asks for a second tap on phones and says what Moku did about it. No ghost
  stone on an illegal point. Friend games have Rematch.
- On a 19×19 phone board a quick tap marks the point; a second tap plays it.
- Short phones keep Accept score above the navigation; no sideways scroll; the
  review badge says Reading while the engine reads.

## 2.13.0

Put the stone where you meant it. On a phone, rest a finger on the board, slide
to the point under the magnifier and lift. A mouse reaches every edge and
corner. Boards are larger on phones, laptops and split screens, and a phone
turned on its side now has a proper layout. After two passes Moku shows which
groups it is unsure of, and a finished game has a Rematch button. Moku's coach
starts talking sooner and fits its words to your rank.

- Split the 2,600-line app shell into focused modules and hooks. Board geometry,
  dead/unsettled/disputed chains and Ask state each have one source.
- Aim on the whole board with nearest-point pointer handling, a crosshair and a
  loupe; lift to play, slide off to cancel.
- Let a player resign, open a drawer or browse while Moku is thinking. Name ko
  and no-liberty refusals. Keep the library when one stored game is corrupt.
- Send KataGo's reading with the first coach request: one model call instead of
  two for most answers. Pass the player's level and key the cache by it.
- Show komi, unsettled and disputed marks in the count. Place reads beside the
  board from 640px and add a landscape phone layout.
- Let a club share one Wi-Fi: 300 engine calls and 10 sign-in links a minute
  per network address (were 90 and 3). Coaching limits are unchanged.
- Refresh Manaburn. Add `npm run test:play` and geometry unit tests.

## 2.12.0

Pass & Play now starts with Moku’s suggested count. Both players can change
it before agreeing. Laptop players can check the numbers beside a larger
board. Asking two questions at once no longer risks spending the last reply twice.

- Share the KataGo ownership request across local and solo scoring. Keep
  agreement rules distinct and preserve manual fallback.
- Separate coaching and engine pacing, serialize uncached turns with D1
  migration 0009 and recheck allowance before inference.
- Refresh Manaburn and add a root maintenance guide and viewport checks.

## 2.11.0

Moku has a new look: a small framed Go board with one stone in the centre.
Moku itself sits on that board with two small dot eyes that blink, follow
its reading, close while it wakes up or when you set its voice to Silent, and smile or sag after a game or a puzzle.
The same mark appears in the browser tab, on your home screen and on the
Privacy and Terms pages.

- Replace the Interval mark and pill-eyed disc with the locked 01 Little Board
  geometry ([design contract](intent/design/contract.md)). Halo and eyes are SVG-mask knockouts, so they work over
  every theme, sheet and room. The tile no longer breathes.
- Show the mark beside the wordmark in the phone header.
- Show asleep while a cold engine starts (polling the wake route) or when the
  voice is Silent, and react to
  puzzle answers: rueful after a wrong try, pleased once solved.
- Add an OS-adaptive `little-board.svg` with a single-cross redraw at ≤32px,
  opaque paper-backed PNGs (16–512, maskable 512), `favicon.ico` and manifest icons.

## 2.10.0

After both players pass, check territory and mark dead groups before accepting
the result. If you disagree with Moku, return to the board and play it out.

- Request KataGo ownership after two passes; allow manual counting on failure.
- Share area scoring and chain toggles across solo and local games. Store pending
  agreement and accepted removals separately from the original move record.

## 2.9.0

Play immediately or find your starting rank with five free positions.
After three games, check your habits, revisit the moves and ask Moku
what to practise next.

- Freeze 45 equal-budget KataGo readings across 15 adaptive positions.
- Store account rank checkpoints and compact replay-derived game summaries
  in D1 (0007–0008). Isolate browser libraries on account switches.
- Restrict habit coaching to evidence-linked selections behind the existing
  guardrail, plan allowances and usage accounting.

## 2.8.1

Tap **A1** to show or hide board coordinates. Pass now looks like Undo,
so it no longer stands out as a special action.

- Reserve a 44×44px coordinate toggle at all board widths, replace the grid SVG with text and inherit plain button styles for Pass.
- Refresh Manaburn and check the glyph, target size and shared borders in Chrome.

## 2.8.0

Play stays free. Choose when to hear coaching, check your remaining replies,
or ask for one lesson from the turning points of your game.

- Add Free, Pro and Master budgets, a monthly inference ledger and reserve Key moments after heavy use. Migrations 0005 and 0006 preserve existing Pro accounts.
- Keep guest and account reply allowances separate on shared networks; retain network pacing and a first-party quota cookie.
- Fence Checkout by account, reconcile live Stripe subscription prices and route subscribers to their configured Customer Portal for changes.
- Separate engine play from cancellable coach activity. Rank KataGo swings for one grounded game review, consolidate budget UI and refresh the board controls.

## 2.7.0

Moku keeps the entire Go studio free forever while adding Moku Pro ($5/month)
for ongoing AI coaching, fast System 1 anti-abuse guardrails, and a smart
side-by-side coaching layout for intermediate laptop windows.

- Added **Moku Pro** ($5/month via Stripe Checkout, Billing Portal, 1-click cancel/resume, and HMAC-SHA256 verified webhooks) plus `migrations/0004_billing_and_guardrails.sql` for subscriptions and per-subject coaching quotas.
- Added a 3-reply free Ask Moku coaching taste strictly rate-limited per browser seat, account, and hashed IP, plus generous Pro fair-use caps (40/day, 400/month), while keeping KataGo play, Puzzles, Learn, themes, game history, accounts, and engine-only review 100% free forever.
- Fronted every uncached AI coaching turn with a fast `liquid/d1.3-ultra` System 1 guardrail (`POST /api/alpha/decisions`, `output_tokens = 0`) blocking off-topic requests, prompt injections, and abusive loops for fractions of a cent before KataGo follow-ups or `google/gemini-helium` run; guardrail checks, blocks, and costs are reported on `/api/coach/usage`.
- Upgraded intermediate laptop viewports (`820px–1180px`) to a clean two-column side-by-side board and docked Ask Moku rail instead of collapsing prematurely into stacked phone view, and refined `<= 768px` phone review mode with a full-width scrubber glued beneath the board.
- Exposed live semver `version` alongside commit `sha` (plus `guardrail` and `billing` readiness) on `/api/health`, and refreshed `@misty-step/manaburn` to latest `master`.

## 2.6.0

- Added bounded, uncached Ask Moku follow-ups with exact KataGo searches after legal variations, comparison playback, and in-drawer history.
- Pinned organic Manaburn in both themes, contained stone swatch feedback, and surfaced voice activity, compact rank and New game through review.
- Generate an accessible coach comparison with per-position boards, replies and engine evidence from the archived evaluation at build time.

## 2.5.0

- Trimmed redundant signed-in chrome (removed `"Signed in"` caption beneath the signed-in profile icon and the Games-drawer sign-in banner) and displayed unsettled skill ranks cleanly (e.g., `27 kyu`) without hedging copy.
- Expanded active Puzzle canvases on desktop and 390px phone with open editorial Puzzles library rows, and locked Learn chapter layout geometry across all six chapters for 0px layout shift on both desktop and 390px viewports.
- Added an animated Manaburn ambient room background (`@misty-step/manaburn/field.mjs` with reduced-motion and 2D phosphor fallback plus quiet-zone mirroring), a crisp Manaburn board finish, and a dedicated Stone style picker (`Classic`, `Matte`, `Manaburn`) persisted in Settings and the board Look popover.
- Upgraded Ask Moku to stream live KataGo-grounded coaching over SSE (`POST /api/moku/explain`) with an expressive live-thinking state, interactive move-by-move animated variation playback (`Path A`, alternating solid Black/White stones, Play/Pause/Prev/Next/Reset controls), plain-English point leads (`Black +` / `White +` / `Even`), and bidirectional hover/tap coordinate highlighting between coach prose and the board.

## 2.4.0

- Added the MIT license, static Privacy Policy and Terms of Service pages, shared theme preference, and navigation from Settings and Learn. Added headed browser coverage and refreshed Manaburn to 0.7.0.

## 2.3.0

- Fixed the table geometry across rail drawers and made direct rail switching possible. Added hash-addressable Learn and Puzzles, chapter memory, board coordinates, capture counts and a turn-end Pass icon.
- Removed Bamboo, added clipped Manaburn halftone gutters and simplified the responsive companion and account controls.
- Revised the grounded coach prompt for small opening differences and made the KataGo playout attribution expandable, with win estimates behind the point-first review.

## 2.2.0

Expanded Moku's Go Coach evaluation suite to a statistically powered 52-position benchmark matching Misty Step's Frontier Eval Standard.

- Expanded `evals/coach-eval/positions/` from 25 to **52 curated real KataGo-analyzed Go positions** (80 playouts, ownership enabled) across 9×9 (20), 13×13 (16), and 19×19 (16) boards covering `opening`, `fighting`, `life-and-death`, `endgame`, `beginner-coaching`, and `silence-control` scenarios, including clear controls for optimal silence and concise intervention.
- Added zero-dependency statistical kernel (`evals/coach-eval/stats.ts`) implementing exact two-sided McNemar paired tests, Wilson and exact Clopper-Pearson confidence intervals, Connor paired McNemar sample sizing, Evan Miller clustered standard errors, unbiased `pass@k` and `pass^k` reliability, swapped-order bias consistency (separating order-flip splits as `inconclusive`), Holm-Bonferroni correction, and explicit Power Verdict Badges (`POWERED_BETTER`, `POWERED_WORSE`, `NON_INFERIOR`, `INCONCLUSIVE`, `UNDERPOWERED`).
- Separated coordinate/move fabrication and ungrounded winrate/score claims (including `"percentage points"` phrasing in `src/grounding.ts`) into a non-compensatory hard-veto grading gate (`evals/coach-eval/grading.ts`) distinct from blind pedagogical clarity scores.
- Ran the live 52-position `google/gemini-helium` vs `google/gemini-4-neon` benchmark (104 attempts/model, swapped-order `anthropic/claude-opus-5.5` blind judging), updated `docs/coach-eval-report.md` and `evals/coach-eval/results/summary.json`, added `evals/evals.yaml` and documented offline/online CLI commands, and added 14 deterministic unit tests in `tests/eval-stats.test.ts` and `tests/eval-grading.test.ts`.
- Refreshed `@misty-step/manaburn` to latest `master`.

## 2.1.0

Moku's coach now reads the position for itself before it speaks, and you can
sign in by email to keep your games on every device and hand your own agent a
key to them.

- The coach is a real tool-using agent. It calls `get_katago_reading` for the move just played and, when it wants them, `get_recent_games` and `get_recurring_blunders` for the player's own history, then decides whether the move deserves a word at the player's setting and what to say. All three tools are read-only.
- Deleted the hand-written coaching sentences and the loss thresholds that decided when Moku spoke. There is no fallback prose: when the model is silent, slow, over budget or says something the engine did not show, Moku says nothing.
- Every reply is checked against the tool outputs before it is shown: a board point or a figure that the tools did not return drops the reply.
- Removed `anthropic/claude-haiku-5.5`. The default coach model is `google/gemini-helium`, chosen over `google/gemini-4-neon` by the benchmark in `evals/coach-eval/` (25 positions, deterministic accuracy, blind judged quality, latency and cost); the result is in `docs/coach-eval-report.md`, served by the app at `/docs/coach-eval-report.md`. `COACH_MODEL` refuses Haiku and Sonnet models.
- Sign in with an emailed link, then add a passkey; or make an account with a passkey alone, no email. Games played as a guest move into the account on first sign-in and follow it to every device. Built on Better Auth with Cloudflare D1; mail goes out through Cloudflare Email Sending.
- Personal API keys in Account: create a named key with chosen scopes, see it once, revoke it any time. `GET /api/v1/me`, `/api/v1/games` and `/api/v1/games/:id` answer `Authorization: Bearer <key>` with rank, record, moves, SGF and KataGo's key moments. `/agents.md` is the guide to hand an agent.
- Removed device-linking codes and the dormant Clerk wiring; `migrations/0003_sign_in.sql` drops their tables and keeps every stored game.
- The Worker needs one new secret, `BETTER_AUTH_SECRET`. Without it the game still plays and sign-in reports that it is not set up.

## 2.0.1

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

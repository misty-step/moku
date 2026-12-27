# Moku

Open a board and play Black. Moku takes White. Click or tap and the stone goes
to the nearest point, even from the wood around the lines. On a touch screen,
rest a finger on the board to see a magnified view and a crosshair, slide to
the point you mean and lift; slide off the board to change your mind. Keyboard
players can focus the board, move with the arrows and press Enter. After a
game, **Rematch** starts the next one on the same board. **New game** is always beside
the board and lets you choose, including your colour, handicap and komi. **Play a friend**
shows a “Scan to play me” code and a link that opens the game directly.
**More**
holds a hint and review, **Games** your boards and new games, **Learn** a short book, **Puzzles** positions checked by KataGo and ones from your own games,
and **Account** shows whether your games, rank and puzzle progress stay in
this browser or sync across devices.

Use **A1** (Board coordinates) to show or hide the letters and numbers around the board. **Settings** holds the board, room, voice and account. Pass ends your turn; the count starts when both players pass in a row.

## What Moku is

Moku plays and teaches with [KataGo](https://github.com/lightvector/KataGo)
1.19.0: the `b18c384nbt` network for reading and the `b18c384nbt-humanv0`
network for choosing moves the way a person of a given rank would. Nothing
about its play or its advice is hand-written.

- **Find my rank (~20s).** Free and optional from Play, Account or Learn.
  Choose one of three points (or Not sure) on five boards. Each correct
  answer raises the difficulty of the next position. KataGo searched each
  offered continuation for 64 visits; the greatest Black lead wins. Replay
  the readings with `evals/placement.ts`. Zero through five matches start at
  25, 24, 21, 15, 8 kyu and 1 dan. A player who knows their rank can state it
  instead, from 30 kyu to 9 dan. This is a starting estimate, not a
  certified rank. The fifth choice sets a checkpoint without adding a game;
  only ranked results after that check adjust the new grade.
- **Pass the position.** Review opens a finished game just before its
  costliest marked move, or the last stone if no move was marked. Choose
  **Share this position** under the slider at any recorded move. Your friend
  can play or pass, compare with the game and any recorded KataGo choice,
  then start a full game against Moku on the same board size.
  The `#position=` fragment holds up to 140 URL-safe characters. It carries
  the stones, rules, turn, forbidden repeats, move number, previous move and
  comparison moves. No player names, account, invitation or game record
  travel with it. Anyone with the link can decode the moves. The challenge
  runs locally and leaves saved boards and rank alone.
- **Puzzles.** Every position in `data/puzzles/` has one answer that KataGo rates
  clearly above every other move, by winning chances or, on 13 × 13 and 19 × 19,
  by points, and up to three tempting wrong moves with the line that refutes
  each. Climb the ranks, or filter by board and theme. A listed wrong move plays
  its refutation on the board and says what it costs. Solved IDs and first tries
  stay in this browser for guests and sync across devices when signed in.
  A hint or miss travels even before a solve.
  Each account keeps the first outcome it receives for a puzzle. Older solves
  without an outcome retain their badge and contribute no score.
  `scripts/generate_moku_puzzles_katago.py` makes
  more on a Colab GPU: put its JSON file in `data/puzzles/` and run `npm test`,
  which replays every line. The list loads when Puzzles opens, not with the board.
  The Colab script ranks a puzzle by how soon KataGo settles on the answer.
  `beginner.json` is the ladder's first rung. `scripts/puzzles.ts label` ranks
  another way: the weakest rank whose players find the answer at least half the
  time, by KataGo's human-style network (which knows nobody weaker than 20 kyu,
  so 25 kyu is graded with the flattened choice Moku plays with there). Goals such as “Save 4 black stones at C3” come from the rules and from
  KataGo's ownership after the answer and after the most tempting mistake. That
  script writes them (its first lines say how to start the engine), replacing the
  file's ranks as it goes; a file without them works too. `… beginner` makes the
  easy ones.
- **Your habits.** In Account or after a game, open your recent patterns for
  free. The first three finished games against Moku or friends unlock the
  comparison. A shared board has no single owner of the moves. D1 stores a
  compact summary alongside each synced move list and derives missing ones
  on first read. A pattern needs two separate games among the last 20.
  Select a dated example to review the move. Ask for a focus to spend one
  coaching reply: the coach can only select a question tied to those
  examples, never write its own statistics. The selection is not cached.
- **Rank.** Ranks run from 30 kyu to 9 dan. Each ranked game against Moku moves
  yours: a win raises it, a loss lowers it by a little less, and the step
  halves each time the direction changes. That staircase settles where you win
  about three games in eight, so Moku wins about 62%. Moku plays one stone
  above your rank. Games shorter than two board widths in moves don't count.
- **Moves.** At kyu ranks Moku's move is one draw from the human network's
  policy for that rank; weaker than 20 kyu the draw is flattened across
  plausible moves. From 1 dan up, each candidate is also discounted by the
  points the search says it gives away. Moku passes only when the search says
  passing is best.
- **Moku's voice.** After your move the Worker compares it with the engine's
  choice. When the engine measures a cost, a coach reads the position and
  decides whether it deserves a word. The coach is a language model. Every
  request already carries KataGo's reading of that position: every stone, the
  win chance and lead, the top five candidates with their lines, and the points
  whose owner your move changed most. So most answers take one model call.
  Two read-only tools are there when it wants more: `get_recent_games` and
  `get_recurring_blunders` (your own stored games and the moves in them the
  engine marked, with the boards they were played on). It is told your rank, so
  a 25 kyu hears plain words and a dan player hears Go terms. Without a rank it
  assumes a beginner may be reading. **Moku's voice** tells it how much
  you want to hear: _Silent_ (no unsolicited comments), _Quiet_ (default), _Key moments_ or _Every move_.
  There are no stock lines. Key moments requires a 15-point win probability drop or at least five points lost with pre-move win probability between 5% and 95%. Two
  checks stand behind it: a reply naming a point or quoting a figure KataGo
  or the tools did not return is refused, and so is one that gives a move to the
  wrong player. The coach gets one more try; then its words are dropped. No draft
  is shown before it passes.
- **Ask Moku.** A hint, "See why" and review all show the same thing: the
  engine's top candidates, the line it expects after each, the estimated
  score for each (win chances under Read by KataGo), how the move played in the game compares, and an optional
  territory estimate, with the coach's words beneath when it had any. The
  number of continuations tried is printed under it. Tap **Why not…?** or ask about a reply
  in your own words. To force a specific sequence type up to five coordinates
  in order, e.g. `F7 H7`. The coach's `compare_lines` tool validates the moves
  and runs KataGo after each proposed sequence, unless the read on screen
  already follows it: then the answer is that same line.
  Switch lines to compare them or return to **Original read**. Follow-ups
  share the voice budget, never use account history, and stay in the open
  drawer rather than the shared explanation cache.
- **What the coach costs & Moku Pro.** Playing KataGo, Puzzles, Learn, themes,
  game history, accounts, and engine-only review stay free forever. AI coaching
  needs `OPENROUTER_API_KEY`; without it Moku plays and reads but does not
  speak. The coaching model is `COACH_MODEL`, by default `google/gemini-helium`,
  chosen by the benchmark in [`docs/coach-eval-report.md`](docs/coach-eval-report.md)
  (served by the app in Settings → How Moku’s coach is tested, or at `/docs/coach-eval-report`);
  Claude Haiku and Sonnet are refused whatever the variable says. Every uncached
  coaching request is fronted by a fast System 1 guardrail (`liquid/d1.3-ultra`
  on OpenRouter Decisions, `output_tokens = 0`) that blocks off-topic requests,
  prompt injections, and abusive loops for fractions of a cent before KataGo
  follow-ups or the coaching model run. Signed-in free players and guests get 3
  free Ask Moku coaching replies (per browser and account, with network-level rate limiting),
  then can choose **Moku Pro** ($5/month; 40 replies/day and 400/month)
  or **Moku Master** ($15/month; 150/day and 1,800/month). Both include Key
  moments and a single-call review of the largest three to five swings,
  re-read from the game with KataGo. Master adds opt-in Every move; it
  switches to Key moments at 120 replies/day, 1,440/month or two million
  Every move tokens/month. D1 records actual usage including silent turns.
  A D1 claim prevents overlapping uncached coaching turns from spending the same reply across tabs or devices.
  Only Free starts Checkout. A separate per-account lease protects concurrent checkout requests;
  paid changes and cancellation use the configured Stripe Customer Portal.
  Subscription events refresh the current price from Stripe, not the event order.
  Cached explanations are reused without a charge. A six-turn/minute burst
  brake and emergency daily circuit breaker protect the service. `GET /api/coach/usage` shows turns, reuse, refusals,
  guardrail checks/blocks, tokens and cost by day, and `/api/health` exposes
  live semver `version` alongside commit `sha`.

## How it runs

The Cloudflare Worker (`src/worker.ts`) serves the Vite build and the API.

| Part         | Where                                       | Notes                                                                                                                                                                            |
| ------------ | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine       | `container/`, `src/engine.ts`               | KataGo (CPU, Eigen AVX2) in a Cloudflare Container behind the `Engine` Durable Object. Sleeps after 10 idle minutes; the page wakes it on load and Moku says so while it starts. |
| Engine logic | `src/kata.ts`, `src/rank.ts`                | Queries, rank profiles, move choice, verdicts. Pure functions.                                                                                                                   |
| Board        | `src/geometry.ts`, `src/Board.tsx`          | One source for points, star points, margins and the nearest intersection to a finger or pointer.                                                                                 |
| Play         | `src/main.tsx`, `src/useMoku.ts`, `src/useAsk.ts` | The current game and what it shows; Moku's replies; everything about a read or question. Drawers and rails are their own files.                                            |
| Puzzles      | `src/bank.ts`, `src/Puzzles.tsx`, `src/PuzzleTable.tsx` | The bank, its filters and wording; the list; one puzzle on the board.                                                                              |
| Friend games | `Match` Durable Object                      | One SQLite object per invite; enforces seats, order, legality and clocks.                                                                                                        |
| Coach        | `src/coach.ts`, `src/grounding.ts`          | The model, its tools and the check on what it says. Benchmarked by `evals/coach-eval/`.                                                                                          |
| Accounts     | D1 `moku`, `src/auth.ts`, `src/accounts.ts` | Better Auth for people, sessions, passkeys and API keys; game records beside them.                                                                                               |
| Personal API | `src/api.ts`, `public/agents.md`            | A player's own rank, games and analysis, read-only, by key.                                                                                                                      |
| Signals      | `src/telemetry.ts`, `src/signals.ts`        | Browser → `/api/events` → PostHog and Sentry.                                                                                                                                    |

**Accounts and sync.** Every browser has a random key; the server knows only
its hash. A first-party cookie retains the original free coaching bucket for a
year, without granting access to games. A guest's rank, games and puzzle
progress live in that browser. Sign-in is
[Better Auth](https://better-auth.com) running on the same D1 database. A
player enters an email address and opens the one-time link Moku sends (through
Cloudflare Email Sending, valid for ten minutes); the first link creates the
account. The browser then uploads the games it already held, so nothing a
guest played is lost, and every signed-in device shares games (the newer copy
of a game wins), the rank computed from placement and later games, and seats in friend games. Once
signed in, a player can add a passkey and use it instead of email next time.
A guest can also make an account with a passkey alone, no email: it works
wherever that passkey does, and cannot be recovered by mail if the passkey is
lost.
_Sign out_ makes the browser a guest again and leaves games and puzzle
progress on the device. Signing in to a different account switches libraries.
Sign-in needs the `BETTER_AUTH_SECRET` secret. Without it the Account drawer
says sign-in isn't set up and play is unaffected.

**Personal API.** Under Account, a signed-in player can create up to ten
personal API keys, each named and limited to what it may read (profile, game
history, KataGo analysis). A key is shown once, stored only as a hash, and can
be revoked at any time. With it, an agent of the player's choosing can call
`GET /api/v1/me`, `/api/v1/games` and `/api/v1/games/{id}`. The guide written
for that agent is served at [`/agents.md`](public/agents.md), and _Copy instructions
with key_ puts the key, the address and only the permitted calls on the clipboard.

**Signals.** Events use a closed list of names and allowed values, carry
`project: "moku"`, `service: "moku"`, the release and the environment, and create no person
profiles. Uncaught browser errors and Worker failures go to PostHog as
`$exception` and, when `SENTRY_DSN` is bound, to Sentry. Set `POSTHOG_HOST` in
`.dev.vars` to point a local Worker somewhere other than PostHog. The answer
to `POST /api/events` lists the status each destination returned, the Worker
logs every delivery, and `/api/health` says which optional services are bound.

| Variable                            | Kind                   | Purpose                                                          |
| ----------------------------------- | ---------------------- | ---------------------------------------------------------------- |
| `REVISION`                          | var, set by deploy     | Commit shown by `/api/health` and on every signal                |
| `ENVIRONMENT`                       | var                    | `production` or `preview`                                        |
| `POSTHOG_KEY`                       | var                    | Public PostHog project token                                     |
| `SENTRY_DSN`                        | secret, optional       | Sentry error reporting                                           |
| `BETTER_AUTH_SECRET`                | secret                 | Signs session cookies. Sign-in is off without it                 |
| `EMAIL`, `EMAIL_FROM`               | binding / var          | Cloudflare Email Sending and the address sign-in links come from |
| `ORIGIN`                            | var, optional          | The public address, when a proxy in front renames it (previews)  |
| `OPENROUTER_API_KEY`, `COACH_MODEL` | secret / var, optional | Turns on the coach, and names its model                          |
| `OPENROUTER_DECISIONS_API_KEY`, `GUARD_MODEL` | secret / var, optional | Scoped key & System 1 guardrail model (default `liquid/d1.3-ultra`) |
| `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, `STRIPE_MASTER_PRICE_ID`, `STRIPE_PORTAL_CONFIG_ID`, `STRIPE_WEBHOOK_SECRET` | secrets, optional | Pro and Master Checkout, Portal, webhook signing |
| `COACH_DAILY_CALLS`                 | var, optional          | Emergency total turns per day (0 pauses; when unset, paid plans use their own caps beyond 300 calls)   |

## Develop

Use Node 24, npm, Chrome and Docker. Run `npm ci`, `npm test`, `npm run build`
and `npm run preview`; the first preview builds the engine image (about 900 MB
of KataGo and networks, checksummed in `container/Dockerfile`). Restart the
preview after rebuilding the client.

After building, `npx tsx tests/position-browser.ts` runs the sharing flow
in headless Chrome with local API fixtures. Screenshots go in `test-results/`.

With the local Worker running:

- `npx tsx tests/live-feel.ts` measures cold and warm navigation and the
  first move in Chrome on a 1440×900 desktop and 390×844 touch phone.
  It saves timings and both themes under `test-results/live-feel/`.
  Run it against the built Worker to include the deployed header rules.
  Use the [studio probe](#what-a-player-can-count-on) on HTTPS for release.

- `npm run test:browser` drives headed Chrome as several devices: voices and
  the coach's words, engine reads, boards and rooms, scoring, puzzles, signing
  in by emailed link on two devices, a passkey, a personal API key used and
  revoked, and both kinds of friend game. Screenshots go in `test-results/`.
  It needs `OPENROUTER_API_KEY` and `BETTER_AUTH_SECRET` in `.dev.vars`, reads
  its sign-in links from a throwaway mail.tm mailbox (or the local send_email outbox with Wrangler `--local` and `MOKU_LOCAL_OUTBOX_PORT` set to the private Wrangler port), and must be pointed
  (`MOKU_TEST_URL`) at the HTTPS address in `ORIGIN`, with `MOKU_MASTER_ACCESS_URL` set to a temporary Master fixture sign-in URL on that preview (and `MOKU_TEST_ENTRY` if a private preview needs an entry link), since passkeys are tied
  to it.
- `npm run test:play` aims with a finger and a trackpad on every board size,
  resigns while Moku is thinking, starts a rematch and measures the board on
  eight screens in both themes. It needs no account.
- `npx tsx tests/laptop.ts` resizes an open board read and checks live system themes.
- `npx tsx tests/scoring-browser.ts` checks live ownership, agreement and
  manual fallback on desktop and phone, in both themes. It needs no account.
  Name widths (`390 1280`) to run only those.
- `npx tsx tests/puzzle-sync-browser.ts` checks guest import, cross-device
  puzzle scoring, retries and account switching with a local Worker and inbox.
- `npx tsx tests/puzzles-browser.ts` solves, fails and finishes real puzzles,
  checks pass wording and New game, on desktop and phone in both themes.
- `npx tsx tests/coach-sheet.ts` joins a slow invite as White, asks for hints in
  and out of practice, measures the phone coach panel and sheets, and tries the
  lesson boards, on desktop and phone in both themes.
- `npm run test:engine` has Moku play itself at two ranks and checks the games
  are legal, end by two passes and go to the stronger rank.
- `npm run test:evals` runs deterministic unit tests for the eval statistical
  kernel (exact McNemar, Wilson/Clopper-Pearson CIs, `pass@k`/`pass^k`,
  swapped-order bias consistency, Power Verdict Badges), non-compensatory
  zero-fabrication hard vetoes, and the curated position bank (`>= 50` legal
  Go positions across 9×9, 13×13, and 19×19).
- `npm run eval:validate`, `npm run eval:stats`, and `npm run eval:report`
  validate the bank, inspect statistical verdict badges, and rebuild
  `docs/coach-eval-report.md` offline. `OPENROUTER_API_KEY=... npm run eval:coach`
  benchmarks coach models across the full bank. See
  [`evals/coach-eval/README.md`](evals/coach-eval/README.md).

These browser and engine checks create real records, so point them at a local or preview Worker.

## Rules

9, 13 and 19 lines. Positional superko, no suicide, area scoring, White +6½
unless the players choose ½ or 7½ komi, or 2–9 handicap stones. Those games
don’t move a rank.
Against Moku and in Pass & Play, two passes in a row open Scoring. Tap a
stone to mark its whole chain dead or alive. Crossed stones are removed for
the count only. Squares show surrounded points. In both modes Moku asks KataGo for ownership
on the same position before both passes. A chain is marked dead when its
average ownership favours the opponent by more than 0.5 on the −1 to +1 scale.
A **?** marks a chain between those limits: KataGo cannot call it, so play it
out or agree. A red ring marks a chain you and Moku count differently.
In solo play, restore Moku’s count or resume to settle a dispute. On a shared board the two players can accept their own changes. Without a
reading, mark groups manually. Accept score saves the result. In online friend
games only, capture dead stones before passing: two passes end play immediately. Review recalculates from the game record; variations are exploratory
and never alter the game. In friend games the first other player to join an
invite takes White; clocks start on join (2 minutes a move live, 3 days in
correspondence) and run on server time.

## Release

`npm run deploy` builds, applies D1 migrations, builds and pushes the engine
image, and deploys with the commit as the revision. It needs Docker and a
Cloudflare token for the account in `wrangler.jsonc`. Before the first deploy
with sign-in, set the signing secret once:
`openssl rand -base64 36 | npx wrangler secret put BETTER_AUTH_SECRET`. Compare `/api/health`
with the reviewed commit, then play a move on the HTTPS site: a new engine
instance takes a little while to start the first time.

## License and policies

Moku is [MIT licensed](LICENSE). Read the [Privacy Policy](https://moku.mistystep.io/privacy)
and [Terms of Service](https://moku.mistystep.io/terms) from Settings or the foot of Learn.
Run `npm run test:legal` against the preview to check both themes and navigation in Chrome.

## What a player can count on

Each [promise](intent) has one stable ID, the file stem followed by `/1`.
The [design contract](intent/design/contract.md) and [identity](intent/design/identity.md)
can be read separately from the rules. The [walks](automations/simulacra) pair a
visitor's goal with private observer instructions. Report evidence per ID.
A scheduled walk alone proves nothing about a particular release.

To audit a committed revision, run `hands inspect . "$SUPERCORTEX"` with the
studio pack catalogue. Expect foundations, studio-craft and game-design,
two design documents and an empty `unwalked` list. For the inherited
Live Feel check use a fresh guest on the candidate HTTPS Worker, confirm
`/api/health` matches, then run the Supercortex probe with
`--selector '.intersection[aria-label="C7"]'`. Use a disposable preview.
Avoid proxies that override asset caching.

<details>
<summary>Where the 21 original briefs went</summary>

These links pin the complete original acceptance criteria, including prior
release decisions. Newer choices are recorded in the design contract.
The API, shared-position challenge, skill map, beginner cues and cross-device
puzzle history also have explicit promises for features that shipped later.

| Original brief at 2a2c510 | Current promises |
| --- | --- |
| [adopt-little-board-mark-and-avatar](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/adopt-little-board-mark-and-avatar.md) | [adopt-little-board-mark-and-avatar](intent/adopt-little-board-mark-and-avatar.md), [materials](intent/materials.md) |
| [agentic-coach-and-better-auth](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/agentic-coach-and-better-auth.md) | [grounding](intent/grounding.md), [powered-coach-eval-suite](intent/powered-coach-eval-suite.md), [accounts](intent/accounts.md), [personal-api](intent/personal-api.md), [limits](intent/limits.md) |
| [dp-r2-polish-mobile-coach-and-state](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/dp-r2-polish-mobile-coach-and-state.md) | [layout](intent/layout.md), [friend-games](intent/friend-games.md), [dialogue](intent/dialogue.md), [thinking](intent/thinking.md), [puzzle-filters](intent/puzzle-filters.md), [learn](intent/learn.md), [powered-coach-eval-suite](intent/powered-coach-eval-suite.md) |
| [go-club-pass2-simulacra-fixes](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/go-club-pass2-simulacra-fixes.md) | [friend-games](intent/friend-games.md), [placement](intent/placement.md), [grounding](intent/grounding.md), [read](intent/read.md), [rules](intent/rules.md), [beginner-cues](intent/beginner-cues.md), [new-game](intent/new-game.md), [aim](intent/aim.md), [layout](intent/layout.md), [agreement](intent/agreement.md) |
| [go-club-refactor-and-polish](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/go-club-refactor-and-polish.md) | [release](intent/release.md), [aim](intent/aim.md), [layout](intent/layout.md), [new-game](intent/new-game.md), [count](intent/count.md), [agreement](intent/agreement.md), [read](intent/read.md), [budget](intent/budget.md), [sound](intent/sound.md) |
| [katago-1000-puzzle-bank-and-rank-ladder](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/katago-1000-puzzle-bank-and-rank-ladder.md) | [puzzle-bank](intent/puzzle-bank.md), [puzzle-filters](intent/puzzle-filters.md), [refutations](intent/refutations.md), [puzzle-sync](intent/puzzle-sync.md), [release](intent/release.md), [live-feel](intent/live-feel.md) |
| [katago-adversarial-puzzles-and-dark-phaedrus-polish](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/katago-adversarial-puzzles-and-dark-phaedrus-polish.md) | [puzzle-bank](intent/puzzle-bank.md), [puzzle-filters](intent/puzzle-filters.md), [refutations](intent/refutations.md), [puzzle-sync](intent/puzzle-sync.md), [grounding](intent/grounding.md), [read](intent/read.md), [rules](intent/rules.md), [new-game](intent/new-game.md), [release](intent/release.md) |
| [mit-license-and-legal-pages](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/mit-license-and-legal-pages.md) | [mit-license-and-legal-pages](intent/mit-license-and-legal-pages.md), [materials](intent/materials.md), [signals](intent/signals.md) |
| [moku-coords-and-pass-button-polish](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/moku-coords-and-pass-button-polish.md) | [layout](intent/layout.md), [aim](intent/aim.md), [rules](intent/rules.md) |
| [moku-organic-manaburn-new-game-and-coach-dialogue](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/moku-organic-manaburn-new-game-and-coach-dialogue.md) | [materials](intent/materials.md), [new-game](intent/new-game.md), [earned-rank](intent/earned-rank.md), [voice](intent/voice.md), [dialogue](intent/dialogue.md), [powered-coach-eval-suite](intent/powered-coach-eval-suite.md) |
| [moku-pro-coaching-guardrails-and-laptop-layout](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/moku-pro-coaching-guardrails-and-laptop-layout.md) | [budget](intent/budget.md), [limits](intent/limits.md), [layout](intent/layout.md), [release](intent/release.md) |
| [moku-thinking-state-usage-and-coords-icon](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/moku-thinking-state-usage-and-coords-icon.md) | [thinking](intent/thinking.md), [budget](intent/budget.md), [layout](intent/layout.md) |
| [moku-tiered-coaching-and-polish](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/moku-tiered-coaching-and-polish.md) | [budget](intent/budget.md), [limits](intent/limits.md), [subscriptions](intent/subscriptions.md), [voice](intent/voice.md), [thinking](intent/thinking.md), [layout](intent/layout.md), [materials](intent/materials.md) |
| [ogs-interactive-scoring-and-stone-removal](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/ogs-interactive-scoring-and-stone-removal.md) | [count](intent/count.md), [agreement](intent/agreement.md), [new-game](intent/new-game.md) |
| [ogs-territory-scoring-responsive-coaching-tiers-and-skill-md](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/ogs-territory-scoring-responsive-coaching-tiers-and-skill-md.md) | [count](intent/count.md), [agreement](intent/agreement.md), [layout](intent/layout.md), [budget](intent/budget.md), [limits](intent/limits.md), [accounts](intent/accounts.md), [release](intent/release.md) |
| [powered-coach-eval-suite](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/powered-coach-eval-suite.md) | [powered-coach-eval-suite](intent/powered-coach-eval-suite.md) |
| [product](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/product.md) | [product](intent/product.md), [aim](intent/aim.md), [sound](intent/sound.md), [materials](intent/materials.md), [opponent](intent/opponent.md), [earned-rank](intent/earned-rank.md), [review](intent/review.md), [friend-games](intent/friend-games.md), [puzzle-bank](intent/puzzle-bank.md), [release](intent/release.md) |
| [real-intelligence-and-polish](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/real-intelligence-and-polish.md) | [opponent](intent/opponent.md), [read](intent/read.md), [voice](intent/voice.md), [materials](intent/materials.md), [accounts](intent/accounts.md), [signals](intent/signals.md) |
| [socratic-skill-placement-and-sgf-habit-coach](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/socratic-skill-placement-and-sgf-habit-coach.md) | [placement](intent/placement.md), [earned-rank](intent/earned-rank.md), [habits](intent/habits.md), [budget](intent/budget.md) |
| [takenoma-polish-minimal-companion-and-quiet-zone](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/takenoma-polish-minimal-companion-and-quiet-zone.md) | [layout](intent/layout.md), [learn](intent/learn.md), [puzzle-filters](intent/puzzle-filters.md), [accounts](intent/accounts.md), [materials](intent/materials.md), [adopt-little-board-mark-and-avatar](intent/adopt-little-board-mark-and-avatar.md), [read](intent/read.md), [rules](intent/rules.md) |
| [ux-polish-manaburn-styles-and-streaming-coach](https://github.com/misty-step/moku/blob/2a2c510eca9c85e4e966a9023e6736b10d682390/intent/ux-polish-manaburn-styles-and-streaming-coach.md) | [accounts](intent/accounts.md), [earned-rank](intent/earned-rank.md), [puzzle-filters](intent/puzzle-filters.md), [learn](intent/learn.md), [materials](intent/materials.md), [thinking](intent/thinking.md), [read](intent/read.md), [dialogue](intent/dialogue.md) |

</details>

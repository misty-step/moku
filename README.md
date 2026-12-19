# Moku

Open a board and play Black. Moku takes White. A tap plays a stone; keyboard
players can focus the board, move with the arrows and press Enter. **More**
holds a hint and review, **Menu** a new game or puzzle, **Games** your boards,
and the **Account** chip shows whether your rank and games live in this browser
or follow you between devices.

## What Moku is

Moku plays and teaches with [KataGo](https://github.com/lightvector/KataGo)
1.19.0: the `b18c384nbt` network for reading and the `b18c384nbt-humanv0`
network for choosing moves the way a person of a given rank would. Nothing
about its play or its advice is hand-written.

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
- **Coaching.** After your move the Worker compares it with the engine's
  choice. Moku speaks only when the engine measures a real loss, and the
  sentence carries that move and that number. **Moku's voice** sets how much:
  _Silent_, _Key moments_ (a move that changes the game) or _Coach_ (anything
  worth learning). There are no stock lines.
- **Ask Moku.** A hint, "See why" and review all show the same thing: the
  engine's top candidates, the line it expects after each, the win chance and
  score for each, how the move played in the game compares, and an optional
  territory estimate. The playout count is printed under it.
- **Translator (optional).** With `OPENROUTER_API_KEY` bound, a language
  model rewords those engine facts into a sentence or two for clear mistakes.
  It is given only the board and the engine's numbers, and the feature is
  absent without the key. Its spend is fenced in four ways: each call is
  small (200 tokens of reply, no model reasoning), a lesson once written is
  stored and reused for free, each visitor gets six new lessons a minute, and
  `COACH_DAILY_CALLS` (default 1000, under ten US cents a day at current
  prices) caps paid calls per UTC day. Past any limit Moku simply adds nothing.
  `GET /api/coach/usage` shows calls, reuse, refusals, tokens and cost by day,
  and every answer is a `coach_explained` event in PostHog with its cost.

## How it runs

The Cloudflare Worker (`src/worker.ts`) serves the Vite build and the API.

| Part         | Where                                       | Notes                                                                                                                                                                            |
| ------------ | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Engine       | `container/`, `src/engine.ts`               | KataGo (CPU, Eigen AVX2) in a Cloudflare Container behind the `Engine` Durable Object. Sleeps after 10 idle minutes; the page wakes it on load and Moku says so while it starts. |
| Engine logic | `src/kata.ts`, `src/rank.ts`                | Queries, rank profiles, move choice, verdicts. Pure functions.                                                                                                                   |
| Friend games | `Match` Durable Object                      | One SQLite object per invite; enforces seats, order, legality and clocks.                                                                                                        |
| Accounts     | D1 `moku`, `src/accounts.ts`, `migrations/` | Accounts, linked devices, game records, one-time codes.                                                                                                                          |
| Signals      | `src/telemetry.ts`, `src/signals.ts`        | Browser → `/api/events` → PostHog and Sentry.                                                                                                                                    |

**Accounts and sync.** Every browser has a random key; the server knows only
its hash. A guest's rank and games live in that browser. _Turn on sync_ creates
an account, and _Add another device_ gives an 8-character code that works once
within ten minutes. Linked devices share games (the newer copy of a game wins),
the rank computed from them, and their seats in friend games. _Stop syncing_
unlinks a device; an account with no devices is deleted with its games. The
code can also travel as a link (`/?link=CODE`), which opens on the linking
step with the code filled in and still asks for a tap.

**Clerk.** Sign-in is built and waits for keys. Set `CLERK_PUBLISHABLE_KEY` as
a Worker variable and add the Clerk frontend host it names to `script-src` and
`connect-src` in `public/_headers`. The Account drawer then offers _Sign in_;
the Worker verifies the session token against that instance's public keys and
links the device to the account for that Clerk user. Until then, device codes
are the way to sync. The server side is covered by tests; the browser side has
not been exercised against a live Clerk instance.

**Signals.** Events use a closed list of names and plain values, carry
`project: "moku"`, the release and the environment, and create no person
profiles. Uncaught browser errors and Worker failures go to PostHog as
`$exception` and, when `SENTRY_DSN` is bound, to Sentry. Set `POSTHOG_HOST` in
`.dev.vars` to point a local Worker somewhere other than PostHog. The answer
to `POST /api/events` lists the status each destination returned, the Worker
logs every delivery, and `/api/health` says which optional services are bound.

| Variable                            | Kind                   | Purpose                                                           |
| ----------------------------------- | ---------------------- | ----------------------------------------------------------------- |
| `REVISION`                          | var, set by deploy     | Commit shown by `/api/health` and on every signal                 |
| `ENVIRONMENT`                       | var                    | `production` or `preview`                                         |
| `POSTHOG_KEY`                       | var                    | Public PostHog project token                                      |
| `SENTRY_DSN`                        | secret, optional       | Sentry error reporting                                            |
| `CLERK_PUBLISHABLE_KEY`             | var, optional          | Turns on Clerk sign-in                                            |
| `OPENROUTER_API_KEY`, `COACH_MODEL` | secret / var, optional | Turns on the translator                                           |
| `COACH_DAILY_CALLS`                 | var, optional          | Paid translator calls allowed per day (default 1000, 0 pauses it) |

## Develop

Use Node 24, npm, Chrome and Docker. Run `npm ci`, `npm test`, `npm run build`
and `npm run preview`; the first preview builds the engine image (about 900 MB
of KataGo and networks, checksummed in `container/Dockerfile`). Restart the
preview after rebuilding the client.

With the local Worker running:

- `npm run test:browser` drives headed Chrome as several devices: voices,
  engine reads, boards and rooms, scoring, puzzles, account linking and both
  kinds of friend game. Screenshots go in `test-results/`.
- `npm run test:engine` has Moku play itself at two ranks and checks the games
  are legal, end by two passes and go to the stronger rank.

Both create real records, so point them at a local or preview Worker. Set
`MOKU_EXPECT_COACH=1` for the browser run when `OPENROUTER_API_KEY` is in
`.dev.vars`, to require the translator's sentence as well.

## Rules

9, 13 and 19 lines. Positional superko, no suicide, area scoring, White +6½.
Capture dead stones before passing; two consecutive passes score the position
as played. Review recalculates from the game record; variations are exploratory
and never alter the game. In friend games the first other player to join an
invite takes White; clocks start on join (2 minutes a move live, 3 days in
correspondence) and run on server time.

## Release

`npm run deploy` builds, applies D1 migrations, builds and pushes the engine
image, and deploys with the commit as the revision. It needs Docker and a
Cloudflare token for the account in `wrangler.jsonc`. Compare `/api/health`
with the reviewed commit, then play a move on the HTTPS site: a new engine
instance takes a little while to start the first time.

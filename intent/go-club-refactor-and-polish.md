# Go-Club Refactoring & Readiness Polish

## Goal

Phaedrus is bringing [Moku](https://moku.mistystep.io) to a live Go club tonight. Players from 25-kyu beginners to dan-level regulars will open it on phones, narrow laptops, and desktops, play real games against Moku or pass-and-play across the table, score games together, and test GoCoach.

This pass makes Moku feel effortless, cohesive, fast, and club-ready—both inside the codebase and across every screen size.

## What Great Looks Like

### 1. Codebase refactoring & simplification
- Audit the repository for dead code, duplicated game/scoring/UI state, and brittle component boundaries.
- Simplify into clean, well-typed modules with one source of truth for game state, board geometry, scoring, and coaching status.
- Preserve existing promises and keep full unit, engine, and browser test coverage passing.

### 2. Go-club ergonomics (phone, narrow laptop, desktop)
- Board sizing and spacing feel balanced and comfortable on mobile phones, narrow 13-inch laptops (including split-view windows), and wide desktops.
- Stone hover, touch precision, and placement ergonomics feel effortless and tactile across 9x9, 13x13, and 19x19 boards—easy to place on the exact intersection you meant with a thumb or trackpad.
- Coordinates, turn cues, captures, and coaching stay legible without crowding the goban.

### 3. Game loop & OGS-style scoring polish
- Starting a game with Moku, hovering intersections right up to board edges and corners, passing, resuming, resigning, and starting a rematch or `New Game` work seamlessly and feel immediate.
- End-of-game dead-stone suggestions and OGS-style territory agreement make it crystal clear what counts as alive, dead, or disputed, how captures and komi add up, and how players finish or resume play cleanly.

### 4. GoCoach clarity & guardrails
- `See Why`, coaching status/thinking cues, and badge feedback read naturally and authentically for real Go club players—helpful and concrete for 25-kyu beginners while honest and grounded for dan-level players.
- Response latency feels snappy, and fair-use/coaching limit states guide players gracefully while keeping Go play uninterrupted.

### 5. Visual craft & verification
- OS `prefers-color-scheme` Light and Dark themes both shine with live system-theme switching and high legibility on board, stones, overlays, and chrome.
- Board and stones feel tactile and quiet, WebAudio stone sounds default ON for games (with clean mute control), and the animated framed-Goban mark is crisp across sizes.
- Run full automated checks and personally inspect live preview screenshots across desktop, narrow laptop, and mobile in both themes (plus an end-to-end game and scoring flow) before shipping to production.

## Success Criteria
- Clean, simplified codebase with passing typecheck, unit tests, engine tests, and browser tests.
- Effortless live play and OGS-style scoring across 9x9, 13x13, and 19x19 on phone, narrow laptop, and desktop.
- Authentic, crisp GoCoach guidance and smooth `New Game` / rematch flow.
- Verified Light and Dark visual craft on the live candidate revision, shipped to `https://moku.mistystep.io`.

# KataGo-Verified Adversarial Puzzles & Dark-Phaedrus Trust Fixes

Replace Moku's four toy demo puzzles with the real KataGo-verified adversarial puzzle bank and resolve the four Dark-Phaedrus Cycle-1 trust and clarity issues found on the live site.

## Outcomes

### 1. Real KataGo-Verified Adversarial Puzzle Bank
- Replace the 4 starter demo puzzles with the **221 KataGo-verified adversarial puzzles** committed at `data/puzzles/moku_verified_puzzles.json` (retain `scripts/generate_moku_puzzles_katago.py` as the reusable Colab GPU generator script).
- Support **`9×9`**, **`13×13`**, and **`19×19`** puzzle boards cleanly across desktop and phone (keeping mobile tap comfort on dense boards).
- Let players filter puzzles by **board size**, **difficulty / rank tier** (`10k`, `5k`, `1k`, `3d+`), and **tactical theme** (`life-and-death`, `semeai`, `tesuji`, `atari-capture`, `ladder-net`, `endgame`).
- When a player plays a **trap move** listed for a puzzle, play back that trap's exact **KataGo refutation line** (2–5 ply sequence) directly on the board so the player sees why the tempting move fails. Give distinct, honest feedback for hint, wrong move, trap refutation, and solved states (never recycling one static sentence for all three).
- Show clear **solved badges and progress** in both the puzzle list and active puzzle view, persisted across reloads.
- Closing or exiting a puzzle returns the player to the **puzzle list** (not Play). Reaching the end of the current filtered set shows a clear completion state instead of silently looping back to puzzle #1.
- Keep personal **From your games** puzzles available alongside the verified bank.
- Load the puzzle bank through a clean, extensible data boundary so future **1,000+** verified puzzle drops in `data/puzzles/` slot straight in without rewriting the puzzle experience.

### 2. Coach Hints Never Suggest the Opponent's Moves
- Before displaying written coach guidance, verify that every board coordinate recommended as a move for the player belongs to the player's side in the underlying KataGo variation (never telling the player to play the opponent's reply).
- When prose fails that color check or conflicts with the verified line, suppress the unverified prose and show only the verified line.
- Keep coach hint continuations aligned with **Best reply?** so the same position never shows contradictory replies between the initial hint and the follow-up.

### 3. Honest Pass & Scoring-State Copy
- Stop showing `"Pass again when you're ready to count"` when the opponent plays on or when counting will not start on the next pass.
- Ensure pass and scoring copy accurately reflects turn and scoring state at every moment (for example, clarifying that counting starts once both players pass, and updating cleanly when Moku continues playing instead of passing).

### 4. First-Class Mid-Game `New game` Action
- Place an unmistakable, visible **`New game`** action directly on the main board chrome during active play (desktop and phone) instead of hiding it inside `•••` or behind a bare `9 × 9 ⌄` size label.
- Keep the existing board-size / setup choice clear and easy to reach without cluttering the quiet goban layout.

### 5. Honest `v0` SemVer Alignment
- Reset Moku's version from premature `2.14.0` to honest **`v0` SemVer** (`0.x.y`) in package metadata and any visible version strings, with a brief changelog note recording the rebaseline to match `IDENTITY.md`.

## Constraints & Continuity
- Preserve zero-friction solo start, QR scan-to-play live friend games, Little Board mark and warm goban craft, WebAudio stone clicks ON by default (with one-tap mute), and live OS `prefers-color-scheme` Light/Dark parity.
- Preserve existing personal/account game state and never break existing board or review flows.
- Keep the initial page load fast (avoid bloating the opening play bundle with the full puzzle dataset if lazy-loading makes sense).

## Acceptance Criteria
1. Puzzles shows the 221 KataGo-verified puzzles across `9×9`, `13×13`, and `19×19` with working filters for board size, difficulty/rank tier, and tactical theme.
2. Playing a verified trap move plays back the exact 2–5 ply KataGo refutation line on the board; hints, wrong moves, and solved states show distinct feedback.
3. Solving a puzzle records a visible solved badge and progress count that survive reload; closing returns to the puzzle list; finishing the last puzzle shows completion rather than silently looping to #1.
4. Automated checks confirm coach hints reject/strip prose that names an opponent move as the player's move and keep hint/Best-reply lines consistent.
5. Passing repeatedly while Moku plays on never displays a false promise that passing again will start the count; copy matches live game state.
6. An unmistakable **`New game`** button is visible directly on the main board chrome mid-game on both desktop (`1440×900`) and phone (`390×844`) in Light and Dark themes.
7. Package and visible version metadata report honest `0.x.y` (`v0`) SemVer.
8. Independent fresh-context review verifies the live app end-to-end across desktop and phone (Light and Dark) with zero regressions on solo play or QR friend play.

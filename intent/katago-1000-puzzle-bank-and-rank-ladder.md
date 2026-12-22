# 1,000+ KataGo-Verified Adversarial Puzzle Bank & Rank Ladder

Upgrade Moku's puzzle experience from 221 to the complete **1,044-puzzle KataGo-verified adversarial bank** committed at `data/puzzles/moku_verified_puzzles.json` (alongside the 17 existing beginner puzzles in `data/puzzles/beginner.json` — **1,061 verified puzzles total**), with fast on-demand loading, smooth rank-ladder filtering across `25k → 3d+`, exact trap refutation playback, and honest `v0` SemVer.

## Outcomes

### 1. Complete 1,000+ Verified KataGo Puzzle Bank
- Serve all **1,044 KataGo-verified adversarial puzzles** from `data/puzzles/moku_verified_puzzles.json` (`9×9`: 359, `13×13`: 441, `19×19`: 244; `0` Go-rule violations, `0` duplicate canonical hashes, `2.94` average verified traps per puzzle, `221` existing ownership `goal` labels preserved) together with the 17 beginner puzzles in `data/puzzles/beginner.json` (**1,061 total**).
- Retain the updated deadlock-proof Colab GPU generator at `scripts/generate_moku_puzzles_katago.py` (KataGo v1.19.0 + `kata1-b18c384nbt`).
- Keep **initial page load fast** with zero puzzle-bank bloat in the opening Play bundle — lazy-load the bank on demand when opening Puzzles, and keep browsing, filtering, and pagination snappy across all 1,061 puzzles on both desktop and phone (no sluggish DOM dumps or multi-megabyte eager JS parsing on `/`).

### 2. Smooth Rank Ladder, Board-Size & Tactical-Theme Filtering
- Offer clean, responsive filtering and accurate counts across:
  - **Rank ladder:** `25k` · `15k` · `10k` · `5k` · `1k` · `3d+` (keeping beginner `24k` puzzles cleanly accessible at the start of the ladder).
  - **Board size:** `9×9` · `13×13` · `19×19`.
  - **Tactical theme:** `semeai`, `life-and-death`, `tesuji`, `atari-capture`, `endgame`, `ladder-net`, `ko` (and automatically supporting any future tag such as `snapback`).
- Keep filtering persistent across reloads, make clearing or changing filters instant, keep `"From your games"` puzzles alongside the verified bank, and preserve solved badges/progress counts across reloads.
- Closing a puzzle returns to the puzzle list; reaching the end of a filtered set shows a clear completion state instead of silently looping to #1.

### 3. Exact Trap Refutation Playback & Honest Score-Lead Feedback
- Playing any listed trap move plays back that trap's exact **2–5 ply KataGo refutation line** directly on the board.
- Support **score-lead-gated** `13×13` and `19×19` puzzles honestly in player-facing feedback: when a trap's decisive penalty is in **points** rather than winrate percentage (for example when winrate is already near a ceiling or floor so winrate barely moves), report the honest **score drop in points** instead of misleading copy like `"winning chances fall from 99% to 99%"`.
- Keep hint, wrong-move, trap-refutation, and solved messages distinct and free of raw placeholders (`undefined`, `NaN`, `null`).

### 4. Dual-Gate Bank Verification & Honest `v0` SemVer
- Update puzzle-bank verification tests so they check all **1,061 puzzles** against the generator's **dual gate** (winrate drop **or** fatal `13×13`/`19×19` score-lead drop) alongside full Go-rule legality (including ko and positional superko), unique IDs, distinct feedback messages, concrete goals that never reveal the answer point, and ID-anchored regression checks (instead of fragile array index assumptions).
- Bump Moku's version under honest **`v0` SemVer** (`0.17.0` or next minor) with a brief changelog note recording the `1,000+` KataGo puzzle bank upgrade and rank-ladder counts.

## Constraints & Continuity
- Preserve zero-friction solo start, QR scan-to-play friend games, Little Board mark, warm goban craft, WebAudio stone clicks ON by default (with one-tap mute), mobile phone coaching layout, and live OS `prefers-color-scheme` Light/Dark parity.
- Preserve existing `beginner.json` and `scripts/puzzles.ts` tooling without requiring a local GPU or KataGo container to build, test, or deploy this release.
- Never alter `data/puzzles/moku_verified_puzzles.json` to drop verified puzzles to satisfy a stale winrate-only assertion.

## Acceptance Criteria
1. Opening Play keeps the initial bundle free of the puzzle-bank dataset; opening Puzzles loads all **1,061 verified puzzles** (`1,044` KataGo bank + `17` beginner) quickly with pagination and zero console errors.
2. Board-size (`9×9` · `13×13` · `19×19`), rank-ladder (`25k` · `15k` · `10k` · `5k` · `1k` · `3d+`, plus beginner `24k`), and tactical-theme (`semeai`, `life-and-death`, `tesuji`, `atari-capture`, `endgame`, `ladder-net`, `ko`) filters all work cleanly together with accurate counts on desktop (`1440×900`) and phone (`390×844`).
3. Playing a trap move on both winrate-gated and score-lead-gated puzzles plays back the exact 2–5 ply KataGo refutation line on the board with honest, non-absurd feedback (reporting point loss when winrate barely moves).
4. Automated puzzle-bank tests pass across all 1,061 puzzles with dual-gate (winrate OR score-lead) verification and full Go-rule legality.
5. Package version and visible version metadata report honest `v0` SemVer with a changelog note for the `1,000+` KataGo bank.
6. Independent fresh-context review verifies the live site across desktop and phone in Light and Dark themes with zero regressions to solo play, phone coaching, solved persistence, or QR friend play.

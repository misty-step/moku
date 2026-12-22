# Moku Go-Club Pass 2: Real Simulacra Fixes (QR Invite, Single Best-Move Truth, Tactical Coach Context & Mobile Polish)

## Why
Before tonight's Go club, four live Go-club simulacra (`25k` mobile beginner, `10k` laptop regular, `2d` strong player, and skeptical club organizer) tested live `https://moku.mistystep.io` right alongside Pass 1 (`e1b8833f`). All four confirmed the core board, bot, scoring engine, audio default, and signup-free start feel solid — and surfaced concrete, high-leverage improvements that will make phones come out tonight.

## High-Leverage Fixes (From All 4 Live Go-Club Simulacra)

### 1. Club Organizer Viral Moment — "Scan to Play Me" QR Code & Shareable Link
- Upgrade the invite screen beyond an 8-character code: show a crisp **"Scan to play me" QR code**, a **shareable direct join link**, and a clean one-tap Share/Copy button.
- Add **Open Graph / Twitter meta tags** so links look sharp in club group chats.
- Surface **"Play a friend · Join"** clearly up front alongside New Game.

### 2. Strong-Player Trust — Single Best-Move Source of Truth & Grounded Tactical Coach Context
- **One best-move truth:** After moves (e.g., `13×13 A1`), keep header, side panel, and coach text reading from the exact **same** single selected best move instead of showing three conflicting coordinates.
- **Tactical coach grounding:** Pass actual **captures, ataris, kos, and adjacency facts** directly into coach context so coach explanations accurately name ko captures/retakes, saving-atari moves, and real orthogonal attachments (avoiding misdescribing diagonal plays as "leaning directly on" a stone or missing ko/atari).
- **Rank selector:** Add an **"I know my rank"** direct picker (and extend beyond `1d` so strong club players start accurately without one quiz miss dropping them to `8k`).

### 3. Beginner & Regular Clarity — Free Atari/Capture Cues, Distinct Illegal Move Feedback & One-Click Rematch
- Show subtle, crisp **free plain-language atari & capture cues** even in default Quiet mode.
- Distinguish **ko** vs **no-liberties/suicide** with clear separate messages, hide the illegal hover ghost on ko points, **acknowledge the player's pass** clearly against Moku, and add a light **pass confirmation** on touch/mobile.
- Streamline **Hint** to lead with **1 recommended move + 1 crisp reason** (distinguishing variation markers clearly in Dark mode).
- Add **one-click Rematch** and clean **komi / handicap / color** choice at game start.

### 4. Layout & Mobile Finish (`1280×720` & `390×664`)
- Keep the board **larger and rock-steady at `1280×720`** (prevent jumping on scoring).
- Ensure **Accept score** stays cleanly visible above bottom nav on short phones (`390×664`).
- Eliminate the **slight horizontal scroll on the phone review screen** and update the **review coach badge** so it shows active reading state instead of `"Quiet"` while reading (flagged as minor leftovers in `v2.13.0`).
- Keep **confirm-tap** / easy aiming on `19×19` mobile (`~18px` point spacing).

## Constraints
- Build cleanly on top of **`v2.13.0`** (`e1b8833f` — preserve every Pass 1 improvement!).
- Strictly `$0`-marginal **`claude-sonnet-5-6` (`medium`)** via Boat Claude Max (zero OpenRouter spend).
- Universal OS `prefers-color-scheme` Light & Dark themes, verified at `1280×720`, `1280×800`, and `390×664`/`390×844` with independent blind review before deploying live to `https://moku.mistystep.io` with bumped semver tag and plain-language release notes.

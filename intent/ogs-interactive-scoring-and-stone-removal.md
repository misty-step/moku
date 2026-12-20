# OGS-Style Interactive Scoring & Dead-Stone Agreement (vs Moku AI & Pass-and-Play)

## Why
Currently `score()` in `src/go.ts` runs naive Tromp-Taylor area flood-fill the moment both players pass, treating every uncaptured dead stone on the board as alive. Because KataGo naturally passes once the board is settled without wasting moves capturing dead stones, a single dead AI stone inside a human's corner poisons the entire empty territory (`border === 3`) and hands Moku an unfair win.

## User Story
As a player finishing a 9x9, 13x13, or 19x19 game against Moku AI or in local Pass-and-Play:
1. When both players pass consecutively, the game enters a calm, unmistakable **Scoring** phase instead of ending abruptly.
2. **Real KataGo ownership pre-marking (vs Moku AI):** Moku queries our live KataGo server with `includeOwnership: true` for the current board position. KataGo's per-intersection ownership map pre-marks dead stone groups (dimmed/marked cleanly) and overlays subtle Black/White territory markers while leaving neutral `dame` intersections unmarked.
3. **Transparent live score tally:** A clean scoring strip shows exact deterministic area math computed on a board copy with dead stones removed: `Black` (`stones + territory`) vs `White` (`stones + territory + 6.5 komi`), the margin, and which groups are marked dead.
4. **Interactive stone-removal & disagreement flow (OGS style):**
   - Tapping any stone toggles its entire connected chain live/dead and immediately recomputes territory markers and area totals with zero layout shift.
   - **Against Moku AI:** If the player agrees with the board state, clicking **Accept score** finalizes the game cleanly. If the player toggles a group in a way that contradicts KataGo's ownership judgment (e.g., marking a live AI group dead to force a win), Moku calmly explains the disagreement and offers **Resume play** (classic Go rule: play it out on the board to prove life or death) or **Reset to Moku's count** — never letting players trivially force bogus wins and never silently overriding them without explanation.
   - **Pass-and-Play:** Both local players can tap any group to agree on dead stones, click **Accept score** to finish, or click **Resume play** to continue from the pass state.
5. **Honest fallback when KataGo is unreachable:** Never fake dead-stone detection with client-side heuristics. If KataGo ownership cannot be fetched, show a clear plain-language notice and open the scoring board with no auto-marked dead stones so the player can mark dead groups manually or resume play.

## Scope Boundary
- Ship **vs Moku AI** and **local Pass-and-Play** in this slice using one shared scoring engine and UI.
- Defer live online multiplayer dual-accept scoring sync to its own dedicated protocol slice (requires distributed agreement & disconnect invariants).

## Verification
- Deterministic unit tests verify area math on dead-stone removal (including single dead stone inside opponent territory, seki/neutral dame intersections remaining uncolored, and exact 6.5 komi arithmetic).
- Live KataGo integration test proves real `includeOwnership: true` data drives dead-stone pre-marking (never a heuristic stub) and catches planted dead-stone/dame scoring bugs.
- Independent blind review walks through a real game ending in two passes on desktop (`1280px`) and phone (`390px`) in Light and Dark modes: verifies pre-marked dead stones, territory overlays, toggling a group, disagreement -> `Resume play`, and `Accept score` -> clean Game Over + New Game flow.
- Release live to `https://moku.mistystep.io` with bumped semver tag and live `/api/health` verification.

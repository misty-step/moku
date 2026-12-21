# OGS Territory Scoring Agreement, Narrow-Laptop Layout, Coaching Guardrails & SKILL.md

Audit and complete Moku's live experience across post-game scoring agreement, narrow-laptop responsiveness, free-play vs. tiered Helium coaching guardrails, and canonical root `SKILL.md`.

First inspect current `master` (including commit `392db473` and prior scoring/layout intents) so you build cleanly on what already landed and fix every real remaining gap without duplicating or regressing working behavior.

## Outcomes

1. **OGS-Style Interactive Dead-Stone & Territory Scoring Agreement**
   - After consecutive pass-pass (vs. Moku AI and local Pass-and-Play), enter an unmistakable, calm **Scoring** phase — never silently ending the game or letting Moku surprise-win on uncaptured dead stones.
   - Both the player and Moku clearly display proposed dead stones and territory ownership (using real KataGo ownership data where available; honest manual fallback if KataGo is unreachable — never fake client-side dead-stone guesses).
   - Players can interactively tap any stone chain to toggle disputed dead/live status, immediately seeing territory ownership and exact area + komi totals update.
   - Players can **Accept score** to finish cleanly or **Resume play** to resolve disputed groups on the board — Moku explains disagreements calmly and never forces an unagreed win.

2. **Narrow-Laptop Breakpoint Fix**
   - Eliminate premature collapse into the cramped mobile layout on standard laptop windows (especially laptops with vertical browser tabs or sidebars, e.g., ~960px–1180px wide).
   - Verify the board, controls, scoring strip, and companion coaching panel remain spacious, legible, and playable with zero clipping or horizontal overflow across narrow laptop, wide desktop (`1280px–1440px`), and phone (`390px`).

3. **Free Core Go Play + Paid/Rate-Guarded Helium Coaching & Account Persistence**
   - Keep full Go play and KataGo engine play **free** for everyone.
   - Architect and enforce clean **paywall and anti-abuse rate guardrails** specifically around token-consuming **Helium coaching** (clear transparent limits, graceful upgrade/wait states, server-side enforcement — never trusting client counters alone).
   - Ensure **Better Auth** account persistence cleanly carries player history and **rank tracking** across sessions, with Light and Dark OS `prefers-color-scheme` support reacting live.

4. **Canonical Root `SKILL.md`**
   - Create a concise, accurate root `SKILL.md` documenting Moku's Go/KataGo architecture, scoring agreement invariants, breakpoint targets, coaching tier/guardrail contract, auth/telemetry boundaries, and live verification steps.

## Verification & Done Criteria
- Test real pass-pass scoring end to end (including dead stone inside opponent territory, toggling a disputed chain, disagreement -> `Resume play`, and `Accept score`) against real KataGo ownership.
- Capture screenshots across narrow laptop (e.g., `1024x768` and `1100x760`), desktop (`1280px`), and phone (`390px`) in **both Light and Dark modes**.
- Verify coaching rate/paywall limits server-side without exposing secrets or blocking free KataGo play.
- Require an independent blind reviewer with fresh context before merging/releasing; confirm live version and `/api/health`.

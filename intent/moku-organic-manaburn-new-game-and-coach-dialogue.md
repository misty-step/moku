# Moku Polish — Organic Manaburn, First-Class New Game, Clean Rank Badges, and Conversational Ask Moku

Refine Moku's playing studio and turn Ask Moku from a one-way critique into an interactive dialogue where players can challenge any recommendation and immediately see the concrete board refutation.

## User Stories & Experience

### 1. Organic Manaburn Room & Clean Stone Picker Hover
- **Organic Manaburn animation:** Replace the caustic Manaburn room background with the calmer, organic Manaburn ambient motion so it feels grounded and effortless to stare at during long games (still honoring reduced-motion preferences).
- **Consistent Stone swatch hover:** Fix the Stone selector hover state in Settings so it stays cleanly contained within its swatch card—matching Board selector swatches—without crossing or colliding with the section divider above Room.

### 2. First-Class New Game & Clean Opponent Rank Badge
- **First-class New Game action:** On game-over and post-game review screens, make **New Game** an unmistakable primary action right where the player expects it next.
- **Concise rank badge & clear voice state:** Replace repeated `"Playing at 26 kyu"` text with a clean, consistent rank badge (for example, `26k` or `26 kyu`) that works identically for Moku AI and future human opponents. Make it immediately clear at a glance when Moku's coaching voice is actively riffing versus quiet.

### 3. Push Back on Ask Moku ("Why not my move?")
- **Interactive follow-up dialogue in Ask Moku:** When Moku flags a move as a mistake (for example, recommending `F7` instead of `H7` when the player thought `H7` was needed to save `H6`), players must be able to push back directly inside the coach drawer—via crisp one-tap follow-up chips (such as *"What if I didn't save that stone?"*, *"Show why my move loses points"*, *"What if they cut?"*) OR a short free-text follow-up question.
- **Engine-verified refutation playback:** Moku's agentic coach answers the follow-up by running real engine analysis on the exact alternative branch the player asked about (for example, comparing what actually happens if Black plays `F7` and White captures `H6` versus Black passively saving `H6` at `H7`), explaining the tradeoff in plain English and animating the concrete sequence step-by-step on the board so the player never has to wonder whether they missed a tactic or Moku had a bug.

### 4. Human-Friendly, Visually Forward Coach Eval Report
- **Readable progressive-disclosure eval view:** Redesign Moku's Go Coach evaluation report so a human owner can understand pass rates, grounding, cost, latency, and real position examples in seconds—leading with clear visual takeaways and progressively disclosing raw per-position transcripts and engine readouts on demand.

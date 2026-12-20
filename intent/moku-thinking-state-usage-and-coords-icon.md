# Moku Polish: Distinct Thinking State, Unified Usage Budget & Visual Coordinates Toggle

## Why
Live playtesting of `Moku v2.7.0` surfaced three sharp UX rough edges in an otherwise beloved interactive coaching experience:
1. **Missing `Thinking…` state:** Moku jumps abruptly from `Quiet` straight into a rendered coaching note with no visible indication while KataGo + Helium are actively reasoning, making it unclear whether Moku has nothing to say or is currently thinking.
2. **Opaque coaching limits:** Players see `"Upgrade to Moku Pro"` or `"X free coaching replies left"` without clearly knowing the free allowance (`3` total) or Pro fair-use budget (`40/day · 400/month`) — currently `Insight.tsx` hides Pro usage until `proDailyUsed >= 20`, never shows the monthly cap, and only mentions that playing KataGo/puzzles/Learn stay free *after* hitting the paywall.
3. **Plain text `A1` coordinates button:** The coordinates toggle uses bare `"A1"` text rather than a crisp, visual board-edge/coordinate-grid icon fitting Moku's calm Manaburn craft.

## User Story
As a player learning Go on Moku (desktop or phone):
1. I can tell at a glance whether Moku is **Silent** (off), **Quiet** (watching, nothing to say), **Thinking…** (actively evaluating or composing a note), or **Coaching** (sharing a move insight) — without false flickers on every normal AI stone placement.
2. Whenever I open Ask Moku, the Voice drawer, or Account, I see one clear, honest summary of my coaching budget (`X of Y free coaching replies left — KataGo play, puzzles & engine reads stay free forever`, or my live Pro daily & monthly fair-use allowance) pulled directly from server limits.
3. Toggling board coordinates uses a clean visual icon button rather than raw `"A1"` text.

## Business Rules & Technical Invariants

### 1. Canonical Coach State (`Silent` | `Quiet` | `Thinking…` | `Coaching`)
- **Keep `engineThinking` strictly separate from `coachThinking`:** KataGo picking White's next stone (`thinking` in `src/main.tsx`) must **never** flip Moku's coach status to `Thinking…` — otherwise every move flickers `Quiet → Thinking… → Quiet` even when Moku has nothing to say.
- **Guarded passive gloss + active Ask Moku state:**
  - Track passive mid-game `gloss(...)` calls with a monotonic request ID/ref that clears cleanly on any new move, undo, game switch, resign, or error so `Thinking…` can **never** get stuck.
  - Debounce passive `Thinking…` by ~250ms so quick silent passes don't flash false alarms, while explicit Ask Moku / follow-up requests (`!read`, pending `activeGloss`, or pending `dialogue.thread`) transition immediately into `Thinking…`.
  - Derive **one canonical coach state** (`Silent` | `Quiet` | `Thinking…` | `Coaching`) across play and review modes without stacking duplicate spinners on top of each other.
  - Give `Thinking…` a calm, refined Manaburn motion cadence and reveal the finished coaching note smoothly (CSS transition, no SSE rewrite), strictly respecting `prefers-reduced-motion: reduce`.

### 2. One Shared `<CoachingBudget />` Component
- Unify the three existing budget displays (`Insight.tsx`, Voice drawer, and Account drawer) into **one shared `<CoachingBudget />` component** — do **not** add a 4th budget badge onto the main board/header chrome so the Go table stays serene.
- Always read `freeLimit`, `freeRemaining`, `proDailyUsed`, `proDailyLimit`, `proMonthlyUsed`, and `proMonthlyLimit` from server `CoachingStatus` — **never hardcode `3`, `40`, or `400` in JSX**.
- **Free tier copy:** Always show remaining allowance out of total (e.g., `2 of 3 free coaching replies left`) alongside the calm reassurance that playing KataGo, puzzles, Learn, and engine board reads stay free forever (visible *before* hitting the paywall, not only after!).
- **Moku Pro copy:** Always show both daily and monthly fair-use usage cleanly (e.g., `4 / 40 today · 18 / 400 this month`) — remove the `proDailyUsed >= 20` hiding condition so Pro players always have transparent visibility.

### 3. Visual Coordinates Toggle (`src/main.tsx`)
- Replace the `"A1"` text inside the board coordinates toggle with a crisp `18–20px` `currentColor` inline SVG icon depicting a subtle Go grid corner with edge ticks/axes, matching existing Lucide stroke weight (`1.5–1.75px`) at a `44×44px` touch target and clear active pressed styling.
- **Accessibility:** Keep a stable `aria-label="Board coordinates"` paired with `aria-pressed={coordinates}` (never flipping `aria-label` between `"Show"`/`"Hide"` alongside `aria-pressed`), and use `title` for `"Board coordinates: on"` / `"Board coordinates: off"`.

## Acceptance Criteria
- Automated tests verify:
  - Engine move selection (`engineThinking`) never triggers coach `Thinking…`.
  - Stale passive gloss responses after a new move / undo / game switch are ignored and never leave `Thinking…` stuck.
  - Shared `<CoachingBudget />` renders dynamic server limits for both free (pre-paywall & exhausted) and Pro (showing both daily and monthly counts from usage 0 upward).
  - Coordinates toggle uses inline SVG with stable `aria-label="Board coordinates"` and accurate `aria-pressed`.
- Independent blind verification visually verifies desktop (`1280px`) and mobile (`390px`, light & dark) screenshots of `Quiet`, `Thinking…`, `Coaching`, `<CoachingBudget />` (free + Pro), and the new coordinates icon before settle and deploy.

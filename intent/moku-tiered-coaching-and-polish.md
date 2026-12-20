# Moku Tiered Coaching, Distinct Thinking State, Unified Budget & UX Polish

## Why
Moku's live KataGo + Helium coaching feels magical, and we now want to turn it into a sustainable, joyful, crystal-clear product with two paid tiers (**Pro $5/mo** and **Master $15/mo**) while folding in our three immediate UX fixes (distinct `Thinking…` state, one unified `<CoachingBudget />`, and a visual Go board-edge coordinates icon) plus refined pass-icon and micro-interaction craft.

## User Stories & Experience

### 1. Three Clear Plans (Free / Pro $5 / Master $15) — Zero Hidden Limits
- **Free (`$0`):** Unlimited KataGo play, puzzles, Learn, and engine board reads stay **free forever**, clearly stated *before* any paywall. Includes `3` free coaching replies so any visitor can experience Ask Moku immediately.
- **Moku Pro (`$5/mo`, `STRIPE_PRICE_ID`):** Designed for thoughtful learners — **Quiet by default** during play, **Key moments** passive coaching (automatically speaks up only on meaningful turning points), on-demand **Ask Moku**, and **"Coach me on the game so far"** (a single focused synthesis grounded in KataGo's top 3–5 inflection points of the current game), backed by transparent daily/monthly fair-use caps.
- **Moku Master (`$15/mo`, `STRIPE_MASTER_PRICE_ID`):** Full Pro capabilities **plus Every-move coaching** mode and higher fair-use budgets, with a server-side token/cost ledger that gracefully steps down from `Every move` to `Key moments` if a player hits their monthly heavy-usage ceiling (never a sudden mid-game brick wall).

### 2. Safe, Duplicate-Proof Stripe Billing & Plan Switching
- **Checkout ONLY for `Free → Paid`:** Starting a subscription from Free opens Stripe Checkout for the chosen tier (`Pro $5/mo` or `Master $15/mo`).
- **Stripe Customer Portal ONLY for `Pro ↔ Master` & Cancel:** Active subscribers upgrading from Pro to Master, downgrading from Master to Pro, updating payment methods, or canceling go straight into Stripe Customer Portal (using `STRIPE_PORTAL_CONFIG_ID`, already provisioned and bound on production Cloudflare Worker `moku` alongside `STRIPE_MASTER_PRICE_ID`) — **never** launching a second Stripe Checkout session that could create duplicate subscriptions.
- **Webhook tier reconciliation:** Stripe webhooks map subscription price IDs cleanly to `"pro"` or `"master"` in D1 and handle proration/upgrades, downgrades, and cancellations accurately.

### 3. Quiet-by-Default Play & Smart KataGo Inflection Triggers
- **Quiet by default during play:** New games start calm (`Quiet` or `Key moments` according to tier & preference, never chattering on every routine move unless the player explicitly selects `Every move` on Master).
- **Garbage-time-guarded `Key moments` trigger:** Passive `Key moments` coaching triggers only on genuine turning points — e.g. `winrate_drop >= 0.15 || (score_drop >= 5 && pre_winrate >= 0.05 && pre_winrate <= 0.95)` — preventing noisy spam in already-decided endgame/garbage-time positions.
- **"Coach me on the game so far":** One clean action in Ask Moku / Review that gathers KataGo's top 3–5 largest swing/inflection moves from the game history and synthesizes them into one clear, grounded coaching review in a single LLM call (zero fabricated analysis).

### 4. Canonical Coach State (`Silent` | `Quiet` | `Thinking…` | `Coaching`), Unified `<CoachingBudget />`, and Visual Polish
- **Canonical coach state:** Keep KataGo move selection (`engineThinking`) strictly separate from `coachThinking` so routine AI moves never flicker `Thinking…`. Guard passive gloss requests with a monotonic request ID that clears cleanly on move/undo/switch/resign/error; debounce passive `Thinking…` (~250ms) while immediate Ask Moku / Game-so-far requests show `Thinking…` right away.
- **One shared `<CoachingBudget />` component:** Consolidate all budget/tier displays (`Insight`, Voice drawer, Account drawer) into one clean server-backed component reading dynamic limits from `CoachingStatus` (never hardcoding limits in JSX, always showing daily & monthly usage for paid tiers from usage 0 upward, and free-forever play reassurance before paywall).
- **Visual coordinates & Pass icons + tactile Manaburn motion:**
  - Replace bare `"A1"` text on the coordinates toggle with an inline SVG Go grid-corner icon (`aria-label="Board coordinates"`, `aria-pressed`).
  - Refine the Pass control icon so it reads unmistakably as "Pass turn" at a glance (no awkward/ambiguous glyph).
  - Refresh `@misty-step/manaburn` from `master` and give coach-state reveals, tier cards, and primary controls calm, tactile Manaburn micro-animations respecting `prefers-reduced-motion: reduce`.

## Acceptance Criteria
- Automated tests cover:
  - Checkout allowed only for `Free → Paid`; active subscribers route strictly to Stripe Customer Portal (`STRIPE_PORTAL_CONFIG_ID`) for `Pro ↔ Master` and cancel (zero duplicate subscription path).
  - Webhook sync for Pro, Master, upgrades, downgrades, and cancellations.
  - Garbage-time guard on `Key moments` triggers + KataGo-grounded top 3–5 inflection payload for *"Coach me on the game so far"*.
  - Server-side cost/token ledger + graceful `Every move → Key moments` step-down on monthly cap.
  - `engineThinking` separation, stale passive gloss cancellation, dynamic `<CoachingBudget />`, SVG coordinates toggle, and crisp Pass icon.
- Independent blind verification checks `1280px` desktop and `390px` mobile in Light & Dark across Free, Pro, and Master views, `Thinking…`, `<CoachingBudget />`, coordinates/Pass icons, and *"Coach me on the game so far"* before settle and deploy.

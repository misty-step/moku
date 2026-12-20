# Moku Adaptive Go Skill Placement & SQL SGF Habit Memory

## Why
`Moku v2.8.1` delivers live KataGo play, tiered coaching (`Free / Pro $5 / Master $15`), and crisp `A1`/Pass controls. Two high-leverage upgrades from our Supercortex Triage Ledger (`X:2119380660288999692` Socratic placement + `X:2128150195246661867` Bitter-Lesson SQL memory) make Moku feel like a true personal Go teacher:
1. **Fast Adaptive Skill Placement (~20s diagnostic):** Let new or returning players run a crisp, optional **5-position KataGo-backed placement check** (adaptive difficulty from 25k to 1d) that calibrates their starting skill rank & AI opponent strength immediately — skipping beginner hand-holding for experienced players while placing beginners comfortably in the ~60% challenge sweet spot.
2. **SQL-Backed SGF Habit Memory in GoCoach:** Persist compact move/blunder summaries per completed game in D1 and let GoCoach query the player's own real game history via structured SQL so *"Coach me on my habits"* / post-game review points out concrete recurring patterns backed strictly by real past game records (zero fabricated stats or invented history!).

## Business Rules & Invariants
- **Strictly optional & fast:** Never gate playing a game behind placement — players can still click straight onto the board at `0s`, or choose *"Find my rank (~20s)"* from Play/Account/Learn.
- **Zero fake AI or invented history:** Placement scores against real KataGo evaluations for curated positions (covering 9×9 & 13×13 opening/capture/life-and-death judgment); habit coaching cites ONLY real stored rows from the signed-in player's D1 game history (honestly stating when fewer than 3 completed games exist).
- **Respect coaching tiers & budgets cleanly:** Placement itself stays **free forever** (just like KataGo play, puzzles, and Learn!); LLM habit synthesis follows the exact existing `CoachingBudget` / tier rules.

## Acceptance Criteria
- Automated tests verify: adaptive 5-position placement updates player rank monotonically across beginner/intermediate/strong answer profiles; SQL habit queries return strictly the authenticated player's own records (never leaking across accounts) and honestly handle `<3` games; zero regressions to v2.8.1 tiers, Portal, `A1` toggle, or `Pass` styling.
- Independent blind verification inspects desktop (`1280px`) and mobile (`390px`) Light & Dark placement flow and habit-review display before settle and deploy.

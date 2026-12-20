# Moku UI Polish: Clean Board Coordinates Toggle & Unified Pass Button Styling

## Why
Phaedrus playtested `Moku v2.8.0` live on `https://moku.mistystep.io` — overall it feels great, with two crisp visual rough edges in the board action bar:
1. **Board coordinates icon looks overly busy/crazy:** Replace the cluttered custom SVG grid icon with a super clean, unmistakable typographic `A1` (or ultra-minimal, immediately legible bordered `A1` micro-glyph matching Lucide stroke weight and Manaburn calm) at a `44×44px` touch target.
2. **Pass button is the lone ghost-outlined button:** In the board controls section, `Pass` stands out awkwardly as the only button carrying a ghost outline border while sibling buttons do not. Unify the action bar button styling so `Pass` sits visually harmoniously alongside its siblings in both Light and Dark themes.

## Acceptance Criteria
- Board coordinates toggle looks calm, crisp, and immediately legible on desktop (`1280px`) and mobile (`390px`) in Light & Dark, keeping `aria-label="Board coordinates"` and `aria-pressed`.
- `Pass` matches the visual treatment of its sibling board controls (no isolated lone ghost outline) while remaining clearly clickable and distinct from primary/destructive actions.
- All existing Moku tests pass and blind verification inspects Light & Dark desktop & mobile screenshots before settle and deploy.

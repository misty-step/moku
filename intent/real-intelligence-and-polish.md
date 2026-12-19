# Moku V2: Real Go Intelligence, Quiet Coaching, Rich Themes & Cross-Device Accounts

Replace toy heuristics with genuine superhuman Go intelligence calibrated to the player, eliminate repetitive filler, elevate the visual craft, and add clear account status and full observability.

## Real Go engine and trustworthy coaching
As a Go player, when I play against the AI or tap "Ask Moku" during review, the moves, win-rate shifts, territory estimates, and suggested variations must come from a real neural Go engine (KataGo, calibrated to stay slightly stronger than me at ~60–65% win rate across 30k to 9d — never a hardcoded heuristic bot). Explain transparently why a recommendation is trustworthy by showing the actual candidate line and score/win-rate swing.

## Configurable verbosity — zero repetitive filler
Let me choose how talkative my opponent/coach is (Silent, Key Moments only, or Coach). Never repeat mechanical filler lines like "Your move. The ring marks my last stone." Stay silent when there is nothing meaningful to teach.

## Craft, themes, drawers & clear account state
Refine the logo and give the little AI companion an intentional visual identity and memorable character feel. Redesign the end-of-game Score drawer and Games drawer (fixing hover horizontal padding and visual hierarchy), add several carefully crafted board and background themes, and show my login/account state clearly in the interface with cross-device rank and game history sync (ready for Clerk authentication). Instrument events tagged specifically to Moku in PostHog and report errors to Sentry.
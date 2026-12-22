# DP-R2 Polish: Mobile Coach Sheet, Guest State Truth, Explain Stream & Beginner Clarity

Dark Phaedrus Round 2 scored https://moku.mistystep.io **8/10** (up from 7/10) and flagged four concrete FAILs plus finish defects before freeze. Fix these live on moku.mistystep.io with clean subtraction and no regressions:

1. **Mobile coach panel (390x844)**: Eliminate the 280px letterbox clipping (447px content cut off by 167px). Let the panel expand or behave like a comfortable sheet so follow-up chips, the question box, the free-reply count, and practice-line path controls are all visible and usable without cutting off.
2. **State honesty**:
   - Show a neutral "Joining..." state until a guest's color is known — never flash "You're Black. Tap any point to begin." to a White guest during load or slow API responses.
   - Fix "Ask Moku for a hint" inside a practice line (currently closes the menu, sends no request, shows nothing). Either fetch a real hint or cleanly exit practice to hint, and make it obvious how to return from "Practice · Game unchanged" to live play.
3. **Clean SSE termination**: Stop client-side cancellation of `/api/moku/explain` from logging `ERR_ABORTED` on every LLM hint; drain/close cleanly once `done` arrives.
4. **Mobile ergonomics & sheets**:
   - Bring mobile link rows (`Find my rank`, `I know my rank`, `Play a friend`) and coach controls (`Send`, follow-up chips, line step/arrow controls) up to >=44px tap targets where practical.
   - Make mobile side sheets (New game, QR invite) span full 390px cleanly (eliminate the 11px exposed strip).
   - Ensure Settings sheet content (including Privacy, Terms, version) is easy to scan and reach without cramped overflow.
5. **Beginner puzzle clarity**:
   - Right now 208/221 puzzles are `10 kyu` with nothing easier while Moku greets players at `24 kyu`. Add real easier beginner puzzles if available or align the greeting/library framing honestly until the KataGo v2 bank lands.
   - Give puzzle cards distinct numbers and concrete goals (e.g., capture, live, connect) instead of repeating generic "White's best move".
6. **Learn & Settings honesty**:
   - Static inline boards in Learn lesson 1 say "Try a corner first" but ignore taps — make them interactive or adjust the copy so it tells the truth.
   - Review the "Go coach evaluation" link in Settings: keep it if clearly framed as public transparency, or soften/unlink internal-sounding phrasing ("Keep Helium.").

Verification: verify on Light/Dark desktop (1440x900) and mobile (390x844), run a fresh isolated blind review, deploy live, and report honest outcomes.

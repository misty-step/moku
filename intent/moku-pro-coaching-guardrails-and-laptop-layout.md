# Moku Pro Coaching Paywall, Anti-Abuse Guardrails, and Smart Narrow-Laptop Layout

Protect Moku's token budget from public spam and prompt injection while keeping the entire core Go studio free, and make intermediate laptop window sizes use screen real estate smartly instead of collapsing prematurely into phone mode.

## User Stories & Experience

### 1. Free Core Studio + Honest Moku Pro Coaching Paywall
- **Everything that doesn't burn AI tokens stays 100% free:** Playing against KataGo, Puzzles, Learn, Board/Stone/Room themes, game history, accounts, and engine-only review remain completely free forever.
- **Generous free taste, then Moku Pro:** Give signed-in free players and guests a small, clearly communicated free taste of AI coaching (3 free Ask Moku coaching messages, strictly rate-limited per IP and account) so anyone can experience the magic. After the free taste, invite players to upgrade to **Moku Pro** ($5/month via Stripe, 1-click cancel) for generous ongoing AI coaching.
- **Real anti-abuse & prompt-injection defense:** Front every AI coaching request with a fast, low-cost System 1 guardrail check (`liquid/d1.3-ultra`) BEFORE the coaching model runs—blocking off-topic requests, prompt injections (such as asking Moku to write code), and abusive loops for fractions of a cent rather than burning coaching tokens. Enforce sensible per-account daily and monthly fair-use caps even on Pro accounts so no single actor can blow out margins, returning a calm, helpful notice when limits are reached.

### 2. Smart Intermediate Laptop Layout (No Premature Mobile Collapse)
- **Use laptop real estate well:** On intermediate desktop/laptop viewport widths (such as 820px–1180px—a laptop window with browser padding or vertical tabs), keep a thoughtful, uncluttered desktop/split experience where the board and the Ask Moku coaching drawer fit cleanly side-by-side or as a compact docked rail rather than collapsing prematurely into cramped phone view.
- **Clean mobile experience:** When truly on a phone viewport (<= 768px / 390px), make the Ask Moku coaching panel crisp, scannable, and effortless to scrub without crowding the board.
- **Clean version stamping:** Expose live semver `version` alongside commit `sha` on `/api/health`.

# Moku V2.1: Real Agentic Go Coach, Eval Harness & Better Auth + Agent API

Upgrade Moku from a stateless single-shot LLM text translator into a genuine tool-using Go Coach Agent backed by measurable evals, and adopt **Better Auth on Cloudflare D1** with personal API keys so players and their personal agents can read full game history and KataGo analysis.

## 1. Real Tool-Using Go Coach Agent & Eval Harness
- **Remove `anthropic/claude-haiku-5.5` completely** (unapproved model). Never route to `haiku` or `sonnet`.
- Replace the stateless single-shot chat completion in `src/coach.ts` with a **thin, real tool-using Coach Agent** equipped with read-only tools:
  - `get_katago_reading` (current position winrate, point lead, top candidate moves, principal variations, ownership delta),
  - `get_recent_games` (player's recent games and moves from D1),
  - `get_recurring_blunders` (repeated tactical/shape mistakes across past games).
- Keep responses concise, grounded strictly in KataGo's real reading (never inventing moves or variations), and respectful of the player's verbosity setting (`Silent / Key moments / Coach`) and existing daily/per-visitor spend guardrails.
- **Coach Model Eval Harness (`evals/coach-eval/`):**
  - Precompute **25 real Go positions** (SGF + KataGo top-5 reads + 3-game player history JSON so evals run fast without requiring live KataGo).
  - Benchmark **`google/gemini-helium`** vs **`google/gemini-4-neon`** head-to-head on:
    1. Deterministic coordinate & KataGo accuracy checks (zero hallucinated moves/scores),
    2. Blind swapped-order teaching-quality grading (`claude/opus-5-5` judge),
    3. Latency and cost per coaching turn.
  - Default production `COACH_MODEL` to whichever wins the quality/latency/cost tradeoff cleanly (`google/gemini-helium` if quality matches, else `google/gemini-4-neon`) and record the benchmark report in `docs/coach-eval-report.md`.

## 2. Better Auth on Cloudflare D1 + Personal Agent API Keys
- Replace ad-hoc guest-only/Clerk-stub account wiring with **Better Auth** running natively on Moku's Cloudflare D1 binding (`env.DB`), supporting seamless guest-to-account upgrade (preserving existing local/D1 games), email magic link / passkey sign-in, and cross-device sync.
- Enable **`@better-auth/api-key`** so any signed-in player can create, view once, and revoke scoped **personal API keys** inside Account settings.
- Expose clean, documented read-only JSON endpoints authenticated via `Authorization: Bearer <api_key>`:
  - `GET /api/v1/me` (profile, current estimated rank, game counts)
  - `GET /api/v1/games` (paginated game history with timestamps, board size, result, rank delta)
  - `GET /api/v1/games/:id` (full move sequence, SGF export, and stored KataGo key-moment/blunder analysis)
- Document the API clearly so a player can hand a key to their personal agent in seconds.

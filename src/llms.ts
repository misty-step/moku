// Concise plain-text guide for autonomous agents and native clients.
// Served at GET /llms.txt (text/plain; charset=utf-8). Every path, header, and
// payload here matches GET /openapi.json verbatim.
import pkg from "../package.json" with { type: "json" };

export function llmsText(origin: string, release = "preview"): string {
  const base = origin.replace(/\/$/, "");
  return `# Moku — Headless Go API Guide

Moku is Misty Step's quiet, modern Go platform with deterministic rules (9x9, 13x13, 19x19; Chinese area scoring, positional superko, no suicide, default komi 6.5), 1,061+ KataGo-verified spoiler-free puzzles, live/correspondence matches, and an adaptive KataGo AI tutor.

- Base URL: ${base}
- Version: v${pkg.version} (${release})
- Health & capabilities: ${base}/api/health
- OpenAPI 3.1.0 spec: ${base}/openapi.json
- Personal API docs: ${base}/agents.md

## Authentication

1. **Public endpoints** (no auth): \`GET /api/health\`, \`GET /openapi.json\`, \`GET /llms.txt\`, \`GET /api/coach/usage\`, \`GET /api/v1\`, \`GET /api/puzzles\`, \`GET /api/puzzles/{id}\`, \`GET /api/puzzles/{id}/hint\`, \`POST /api/puzzles/{id}/attempt\`.
2. **Guest / browser seat** (\`seatBearer\`): \`Authorization: Bearer <64 lowercase hex chars>\`.
   Any agent can mint seat tokens locally with zero signup (e.g. \`openssl rand -hex 32\`).
   Required for \`/api/games*\`, \`/api/moku/*\`, and \`/api/me\`.
3. **Signed-in session** (\`seatBearer\` + \`sessionCookie\`): Better Auth cookie from \`POST /api/auth/sign-in/magic-link\` (or passkey), paired with your seat Bearer token. Required for \`PUT /api/me/games\`, \`PUT /api/me/puzzles\` (also requires \`x-moku-account: <userId>\`), \`PUT /api/me/placement\`, \`GET/POST /api/me/habits\`, \`/api/me/keys*\`, \`POST /api/me/leave\`, and \`/api/billing/*\`.
4. **Personal read-only API v1** (\`personalApiKey\`): \`Authorization: Bearer moku_<key>\` with \`profile\` for \`GET /api/v1/me\` or \`games\` for \`GET /api/v1/games\` and \`GET /api/v1/games/{id}\`. Add \`analysis\` to \`games\` to include KataGo moments.

## Workflow 1: Health & Spec Discovery

\`\`\`sh
curl -sS ${base}/api/health
curl -sS ${base}/openapi.json | { head -c 400 && cat >/dev/null; }
\`\`\`

## Workflow 2: Deterministic Go Game Loop (No Account or Engine Required)

Create a 9x9 match as Black, join as White, inspect legal moves, submit moves using Go coordinates (\`"E5"\`, \`"pass"\`, \`"resign"\`) or integer indices (\`0..80\`, \`-1\` for pass), and compute deterministic Chinese area scoring.

\`\`\`sh
BLACK=$(openssl rand -hex 32)
WHITE=$(openssl rand -hex 32)

# 1. Create a 9x9 live match as Black (returns 8-char invite code in .id)
CODE=$(curl -sS -X POST ${base}/api/games \\
  -H "Authorization: Bearer $BLACK" \\
  -H "Content-Type: application/json" \\
  -d '{"mode":"live","size":9,"color":1}' | jq -r .id)

# 2. Join the open White seat
curl -sS -X POST ${base}/api/games/$CODE/join \\
  -H "Authorization: Bearer $WHITE" \\
  -H "Content-Type: application/json" \\
  -d '{}'

# 3. Read full match state and deterministic legal moves
curl -sS ${base}/api/games/$CODE \\
  -H "Authorization: Bearer $BLACK"
curl -sS ${base}/api/games/$CODE/legal \\
  -H "Authorization: Bearer $BLACK"

# 4. Play alternating moves (ply must match pos.moves.length; mismatches return 409)
curl -sS -X POST ${base}/api/games/$CODE/move \\
  -H "Authorization: Bearer $BLACK" \\
  -H "Content-Type: application/json" \\
  -d '{"move":"E5","ply":0}'

curl -sS -X POST ${base}/api/games/$CODE/move \\
  -H "Authorization: Bearer $WHITE" \\
  -H "Content-Type: application/json" \\
  -d '{"move":"E6","ply":1}'

# 5. End by two consecutive passes (or send {"move":"resign","ply":2})
curl -sS -X POST ${base}/api/games/$CODE/move \\
  -H "Authorization: Bearer $BLACK" \\
  -H "Content-Type: application/json" \\
  -d '{"move":"pass","ply":2}'

curl -sS -X POST ${base}/api/games/$CODE/move \\
  -H "Authorization: Bearer $WHITE" \\
  -H "Content-Type: application/json" \\
  -d '{"move":"pass","ply":3}'

# 6. Compute deterministic Chinese area score (or POST {"dead":["E6"]} to remove dead stones)
curl -sS ${base}/api/games/$CODE/score \\
  -H "Authorization: Bearer $BLACK"
\`\`\`

## Workflow 3: Deterministic Spoiler-Free Go Puzzles (Public, No Auth)

Browse Learn exercises and KataGo-verified puzzles without spoilers, request a non-spoiling hint, and submit move attempts.

\`\`\`sh
# 1. List beginner puzzles (solutions are never included)
curl -sS "${base}/api/puzzles?tier=learn&limit=5"

# 2. Inspect a puzzle's board, stones, and legal moves
curl -sS ${base}/api/puzzles/learn-liberty

# 3. Request a theme/region hint (add ?reveal=true only when you want the answer)
curl -sS ${base}/api/puzzles/learn-liberty/hint

# 4. Submit a move attempt (vertex string or board index)
curl -sS -X POST ${base}/api/puzzles/learn-liberty/attempt \\
  -H "Content-Type: application/json" \\
  -d '{"move":"E4"}'
\`\`\`

## Workflow 4: KataGo Engine Reads & Personal History

- \`POST /api/moku/move\` (seatBearer): Ask KataGo for a rank-matched move (\`{"size":9,"moves":[40],"grade":20}\`).
- \`POST /api/moku/ask\` (seatBearer): Get canonical KataGo winrate, score lead, ownership, and top 3 lines.
- \`POST /api/moku/score\` (seatBearer): Get KataGo ownership vector after two consecutive passes.
- \`POST /api/moku/explain\` (seatBearer): Grounded AI coach explanation (JSON or SSE with \`"stream":true\`).
- \`GET /api/v1/me\`, \`GET /api/v1/games\`, \`GET /api/v1/games/{id}\` (\`Authorization: Bearer moku_<key>\`): Read-only player profile, SGF, and KataGo key moments.
`;
}

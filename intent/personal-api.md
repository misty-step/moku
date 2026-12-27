# Letting my agent read my games

1. I can create, scope and revoke read-only personal keys and hand an agent instructions without exposing my other records.

## Acceptance

Better Auth supports up to ten named keys. Show each once with separate copy actions for
the key and instructions. Store only hashes. Document Bearer usage at /agents.md.
Preserve /api/v1 discovery, /api/v1/me profile, rank and counts, /api/v1/games
pagination with timestamps, board size, result and rank delta, and /api/v1/games/{id}
moves, SGF and stored KataGo moments under the appropriate profile, games and analysis
scopes.

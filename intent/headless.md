# Playing without the page

1. An agent can discover the HTTP API, play a legal game and attempt a spoiler-free puzzle from the published instructions.

## Acceptance

Keep /openapi.json (OpenAPI 3.1), /llms.txt, /agents.md and /api/health aligned with the
running release. Preserve every operation and error contract in src/openapi.ts,
including auth, session and guest sync, keys, billing, events, engine and usage. Keep
public puzzle list, detail, hint and attempt separate. Keep match create, join, read,
legal, move, pass, resign and deterministic score. Accept coordinates and integer
indices. Keep public discovery briefly cacheable and private responses out of caches.

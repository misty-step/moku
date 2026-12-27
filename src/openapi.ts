// Complete OpenAPI 3.1.0 specification for Moku's Headless-by-Default HTTP API.
// Served at GET /openapi.json and validated with Redocly + contract tests.
import pkg from "../package.json" with { type: "json" };

const jsonContent = (schema: Record<string, unknown>) => ({
  "application/json": { schema },
});

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const headerRef = (name: string) => ({ $ref: `#/components/headers/${name}` });

const noStoreHeaders = { "Cache-Control": headerRef("CacheControlNoStore") };
const publicCacheHeaders = { "Cache-Control": headerRef("CacheControlPublic") };

const errorResponse = (description: string) => ({
  description,
  headers: noStoreHeaders,
  content: jsonContent(ref("ErrorResponse")),
});

const v1ErrorResponse = (description: string) => ({
  description,
  headers: noStoreHeaders,
  content: jsonContent(ref("V1ErrorResponse")),
});

const matchCodeParam = {
  name: "code",
  in: "path",
  required: true,
  description: "Eight-character invite code (uppercase A-H, J-N, P-Z, 2-9).",
  schema: { type: "string", pattern: "^[A-HJ-NP-Z2-9]{8}$" },
};

const puzzleIdParam = {
  name: "id",
  in: "path",
  required: true,
  description: "Puzzle identifier (e.g. `learn-liberty` or `moku-9x9-...`).",
  schema: { type: "string", pattern: "^[A-Za-z0-9_-]{1,64}$" },
};

const accountHeaderParam = (required: boolean) => ({
  name: "x-moku-account",
  in: "header",
  required,
  description:
    "Expected signed-in user ID. Rejects stale cross-account writes with 409; required on PUT /api/me/puzzles.",
  schema: { type: "string" },
});

export function openApiDocument(origin: string, release = "preview") {
  const canonicalOrigin = origin.replace(/\/$/, "");
  const servers =
    canonicalOrigin === "https://moku.mistystep.io"
      ? [{ url: canonicalOrigin, description: "Moku production" }]
      : [
          { url: canonicalOrigin, description: "Current Moku instance" },
          { url: "https://moku.mistystep.io", description: "Moku production" },
        ];

  return {
    openapi: "3.1.0",
    info: {
      title: "Moku HTTP API",
      version: pkg.version,
      summary:
        "Headless-by-Default Go platform, deterministic match/puzzle API, KataGo engine & coaching API.",
      description:
        "Moku's JSON API for playing deterministic Go matches, solving spoiler-free KataGo-verified puzzles, querying KataGo readings and AI coaching, syncing player records, and reading personal game history.",
      license: {
        name: "MIT",
        url: "https://opensource.org/licenses/MIT",
      },
      "x-release": release,
    },
    servers,
    tags: [
      {
        name: "Discovery",
        description:
          "Service health, OpenAPI spec, agent guide, and telemetry.",
      },
      {
        name: "Games",
        description:
          "Deterministic online Go matches (create, join, read board, inspect legal moves, submit moves/pass/resign, deterministic Chinese area scoring).",
      },
      {
        name: "Puzzles",
        description:
          "Public, deterministic, spoiler-free Learn exercises and KataGo-verified Go puzzles.",
      },
      {
        name: "Engine",
        description:
          "KataGo move selection, board readings, ownership scoring, and grounded AI coach endpoints.",
      },
      {
        name: "Account",
        description:
          "Guest/session status, cross-device game & puzzle sync, rank placement, habits, and personal API key management.",
      },
      {
        name: "Personal API v1",
        description:
          "Scoped read-only personal API for a player's rank, game history, SGF records, and KataGo key moments.",
      },
      {
        name: "Billing",
        description:
          "Stripe subscription checkout, portal, reconciliation, and webhook handling for Moku Pro/Master coaching.",
      },
      {
        name: "Auth",
        description:
          "Better Auth magic-link sign-in, session lookup, and sign-out.",
      },
    ],
    components: {
      securitySchemes: {
        seatBearer: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "64-lowercase-hex",
          description:
            "Guest/browser seat token: `Authorization: Bearer <64 lowercase hex chars>`. Any agent can generate one locally (`openssl rand -hex 32`) with no account required. Only its SHA-256 hash is stored.",
        },
        sessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "better-auth.session_token",
          description:
            "Better Auth session cookie established via magic-link or passkey sign-in.",
        },
        personalApiKey: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "moku_<key>",
          description:
            "Scoped personal API key (`Authorization: Bearer moku_...`) created in Account → Personal API keys. Scopes: `profile`, `games`, `analysis`.",
        },
        stripeSignature: {
          type: "apiKey",
          in: "header",
          name: "stripe-signature",
          description: "Stripe webhook HMAC signature header.",
        },
      },
      headers: {
        CacheControlNoStore: {
          description: "Dynamic API responses are never cached.",
          required: true,
          schema: { type: "string", const: "no-store" },
        },
        CacheControlPublic: {
          description: "Short-lived public cache for discovery documents.",
          required: true,
          schema: { type: "string", const: "public, max-age=60" },
        },
        SetTrialCookie: {
          description:
            "Sets an HttpOnly Secure __Host-moku-trial cookie on first guest /api/me call.",
          required: false,
          schema: { type: "string" },
        },
        SetSessionCookie: {
          description: "Sets or clears Better Auth session cookies.",
          required: false,
          schema: { type: "string" },
        },
      },
      schemas: {
        ErrorResponse: {
          type: "object",
          required: ["error"],
          additionalProperties: false,
          properties: {
            error: { type: "string" },
            code: { type: "string" },
            resetAt: { type: "string", format: "date-time" },
            coaching: ref("CoachingStatus"),
          },
        },
        V1ErrorResponse: {
          type: "object",
          required: ["error", "docs"],
          additionalProperties: false,
          properties: {
            error: { type: "string" },
            docs: { type: "string" },
          },
        },
        OkResponse: {
          type: "object",
          required: ["ok"],
          additionalProperties: false,
          properties: {
            ok: { type: "boolean" },
          },
        },
        BoardSize: {
          type: "integer",
          enum: [9, 13, 19],
        },
        Color: {
          type: "integer",
          enum: [1, 2],
          description: "1 = Black, 2 = White.",
        },
        Cell: {
          type: "integer",
          enum: [0, 1, 2],
          description: "0 = empty, 1 = Black stone, 2 = White stone.",
        },
        MoveInput: {
          oneOf: [
            {
              type: "integer",
              minimum: -1,
              maximum: 360,
              description: "Zero-based row-major board index, or -1 for pass.",
            },
            {
              type: "string",
              description:
                "Go coordinate (`A1`–`T19`, omitting `I`), `pass`, or (on match move endpoints) `resign`.",
            },
          ],
        },
        HealthResponse: {
          type: "object",
          required: [
            "ok",
            "service",
            "version",
            "release",
            "sha",
            "openapi",
            "llms",
            "posthog",
            "sentry",
            "coach",
            "guardrail",
            "billing",
            "signIn",
          ],
          additionalProperties: false,
          properties: {
            ok: { type: "boolean", const: true },
            service: { type: "string", const: "moku" },
            version: { type: "string" },
            release: { type: "string" },
            sha: { type: "string" },
            openapi: { type: "string", const: "/openapi.json" },
            llms: { type: "string", const: "/llms.txt" },
            posthog: { type: "boolean" },
            sentry: { type: "boolean" },
            coach: { type: "boolean" },
            guardrail: { type: "boolean" },
            billing: {
              type: "object",
              required: ["on"],
              additionalProperties: false,
              properties: { on: { type: "boolean" } },
            },
            signIn: {
              type: "object",
              required: ["on", "email"],
              additionalProperties: false,
              properties: {
                on: { type: "boolean" },
                email: { type: "boolean" },
              },
            },
          },
        },
        CoachUsageResponse: {
          type: "object",
          required: [
            "on",
            "model",
            "guard_model",
            "benchmark",
            "daily_turn_limit",
            "days",
          ],
          additionalProperties: false,
          properties: {
            on: { type: "boolean" },
            model: { type: "string" },
            guard_model: { type: "string" },
            benchmark: { type: "string" },
            daily_turn_limit: { type: "integer" },
            days: {
              type: "array",
              items: {
                type: "object",
                required: ["day", "turns", "cost_usd", "guard_cost_usd"],
                additionalProperties: true,
                properties: {
                  day: { type: "string" },
                  turns: { type: "integer" },
                  cost_usd: { type: "number" },
                  guard_cost_usd: { type: "number" },
                },
              },
            },
          },
        },
        Position: {
          type: "object",
          required: [
            "size",
            "board",
            "turn",
            "captures",
            "moves",
            "hashes",
            "passes",
          ],
          additionalProperties: false,
          properties: {
            size: ref("BoardSize"),
            board: { type: "array", items: ref("Cell") },
            turn: ref("Color"),
            captures: {
              type: "array",
              minItems: 2,
              maxItems: 2,
              items: { type: "integer", minimum: 0 },
              description: "[blackCaptures, whiteCaptures]",
            },
            moves: {
              type: "array",
              items: { type: "integer", minimum: -1, maximum: 360 },
            },
            hashes: { type: "array", items: { type: "string" } },
            passes: { type: "integer", minimum: 0, maximum: 2 },
            handicap: { type: "integer", minimum: 0, maximum: 9 },
            komi: { type: "number", enum: [0.5, 6.5, 7.5] },
          },
        },
        OnlineState: {
          type: "object",
          required: ["me", "joined", "deadline"],
          additionalProperties: false,
          properties: {
            me: ref("Color"),
            joined: { type: "boolean" },
            deadline: { type: ["integer", "null"] },
            timeout: ref("Color"),
          },
        },
        OnlineGame: {
          type: "object",
          required: ["id", "mode", "pos", "updated", "online"],
          additionalProperties: false,
          properties: {
            id: { type: "string", pattern: "^[A-HJ-NP-Z2-9]{8}$" },
            mode: { type: "string", enum: ["live", "correspondence"] },
            pos: ref("Position"),
            started: { type: "integer" },
            updated: { type: "integer" },
            resigned: ref("Color"),
            online: ref("OnlineState"),
          },
        },
        CreateGameRequest: {
          type: "object",
          required: ["mode", "size"],
          additionalProperties: false,
          properties: {
            mode: { type: "string", enum: ["live", "correspondence"] },
            size: ref("BoardSize"),
            handicap: { type: "integer", enum: [0, 2, 3, 4, 5, 6, 7, 8, 9] },
            komi: { type: "number", enum: [0.5, 6.5, 7.5] },
            color: ref("Color"),
          },
        },
        SubmitMoveRequest: {
          type: "object",
          required: ["move", "ply"],
          additionalProperties: false,
          properties: {
            move: ref("MoveInput"),
            ply: {
              type: "integer",
              minimum: 0,
              description:
                "Expected current move count (optimistic concurrency check; mismatches return 409).",
            },
          },
        },
        LegalStateResponse: {
          type: "object",
          required: [
            "id",
            "mode",
            "size",
            "ply",
            "turn",
            "turnColor",
            "me",
            "yourTurn",
            "joined",
            "finished",
            "passes",
            "resigned",
            "timeout",
            "komi",
            "handicap",
            "captures",
            "koPoint",
            "koVertex",
            "legalMoves",
            "legalVertices",
            "board",
          ],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            mode: { type: "string", enum: ["live", "correspondence"] },
            size: ref("BoardSize"),
            ply: { type: "integer", minimum: 0 },
            turn: ref("Color"),
            turnColor: { type: "string", enum: ["Black", "White"] },
            me: ref("Color"),
            yourTurn: { type: "boolean" },
            joined: { type: "boolean" },
            finished: { type: "boolean" },
            passes: { type: "integer", minimum: 0, maximum: 2 },
            resigned: { type: ["integer", "null"], enum: [1, 2, null] },
            timeout: { type: ["integer", "null"], enum: [1, 2, null] },
            komi: { type: "number" },
            handicap: { type: "integer", minimum: 0, maximum: 9 },
            captures: {
              type: "array",
              minItems: 2,
              maxItems: 2,
              items: { type: "integer", minimum: 0 },
            },
            koPoint: { type: ["integer", "null"] },
            koVertex: { type: ["string", "null"] },
            legalMoves: {
              type: "array",
              items: { type: "integer", minimum: -1, maximum: 360 },
            },
            legalVertices: {
              type: "array",
              items: { type: "string" },
            },
            board: { type: "array", items: ref("Cell") },
          },
        },
        ScoreGameRequest: {
          type: "object",
          additionalProperties: false,
          properties: {
            dead: {
              type: "array",
              description:
                "Optional list of agreed dead stone indices or Go vertices to remove before area counting.",
              items: {
                oneOf: [
                  { type: "integer", minimum: 0, maximum: 360 },
                  { type: "string" },
                ],
              },
            },
          },
        },
        GameScoreResponse: {
          type: "object",
          required: [
            "id",
            "size",
            "ply",
            "komi",
            "finished",
            "status",
            "winner",
            "by",
            "margin",
            "result",
            "black",
            "white",
            "dead",
            "deadVertices",
            "territory",
          ],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            size: ref("BoardSize"),
            ply: { type: "integer", minimum: 0 },
            komi: { type: "number" },
            finished: { type: "boolean" },
            status: { type: "string", enum: ["in_progress", "finished"] },
            winner: {
              type: ["string", "null"],
              enum: ["Black", "White", null],
            },
            by: {
              type: ["string", "null"],
              enum: ["points", "resignation", "time", null],
            },
            margin: { type: ["number", "null"] },
            result: { type: ["string", "null"] },
            black: { type: "number" },
            white: { type: "number" },
            dead: { type: "array", items: { type: "integer", minimum: 0 } },
            deadVertices: { type: "array", items: { type: "string" } },
            territory: { type: "array", items: ref("Cell") },
          },
        },
        FacetCount: {
          type: "object",
          required: ["id", "label", "count"],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            label: { type: "string" },
            count: { type: "integer", minimum: 0 },
          },
        },
        PuzzleSummary: {
          type: "object",
          required: [
            "id",
            "number",
            "name",
            "task",
            "size",
            "toPlay",
            "turn",
            "komi",
            "tier",
            "tierLabel",
            "theme",
            "themeLabel",
          ],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            number: { type: ["integer", "null"] },
            name: { type: ["string", "null"] },
            task: { type: ["string", "null"] },
            size: ref("BoardSize"),
            toPlay: { type: "string", enum: ["Black", "White"] },
            turn: ref("Color"),
            komi: { type: "number" },
            tier: { type: "string" },
            tierLabel: { type: "string" },
            theme: { type: "string" },
            themeLabel: { type: "string" },
          },
        },
        PuzzleListResponse: {
          type: "object",
          required: [
            "total",
            "limit",
            "offset",
            "nextOffset",
            "tiers",
            "themes",
            "puzzles",
          ],
          additionalProperties: false,
          properties: {
            total: { type: "integer", minimum: 0 },
            limit: { type: "integer", minimum: 1, maximum: 100 },
            offset: { type: "integer", minimum: 0 },
            nextOffset: { type: ["integer", "null"] },
            tiers: { type: "array", items: ref("FacetCount") },
            themes: { type: "array", items: ref("FacetCount") },
            puzzles: { type: "array", items: ref("PuzzleSummary") },
          },
        },
        PuzzleDetailResponse: {
          type: "object",
          required: [
            "id",
            "number",
            "name",
            "task",
            "prompt",
            "size",
            "toPlay",
            "turn",
            "komi",
            "tier",
            "tierLabel",
            "theme",
            "themeLabel",
            "board",
            "stones",
            "legalMoves",
            "legalVertices",
          ],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            number: { type: ["integer", "null"] },
            name: { type: ["string", "null"] },
            task: { type: ["string", "null"] },
            prompt: { type: "string" },
            size: ref("BoardSize"),
            toPlay: { type: "string", enum: ["Black", "White"] },
            turn: ref("Color"),
            komi: { type: "number" },
            tier: { type: "string" },
            tierLabel: { type: "string" },
            theme: { type: "string" },
            themeLabel: { type: "string" },
            board: { type: "array", items: ref("Cell") },
            stones: {
              type: "array",
              items: {
                type: "array",
                minItems: 2,
                maxItems: 2,
                items: { type: "string" },
              },
            },
            legalMoves: {
              type: "array",
              items: { type: "integer", minimum: -1, maximum: 360 },
            },
            legalVertices: { type: "array", items: { type: "string" } },
          },
        },
        PuzzleHintResponse: {
          type: "object",
          required: [
            "id",
            "hint",
            "region",
            "theme",
            "themeLabel",
            "answer",
            "answerIndex",
            "answerMessage",
          ],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            hint: { type: "string" },
            region: { type: "string" },
            theme: { type: "string" },
            themeLabel: { type: "string" },
            answer: { type: ["string", "null"] },
            answerIndex: { type: ["integer", "null"] },
            answerMessage: { type: ["string", "null"] },
          },
        },
        PuzzleAttemptRequest: {
          type: "object",
          required: ["move"],
          additionalProperties: false,
          properties: {
            move: {
              oneOf: [
                { type: "integer", minimum: -1, maximum: 360 },
                { type: "string" },
              ],
            },
          },
        },
        PuzzleAttemptResponse: {
          type: "object",
          required: ["id", "move", "vertex", "outcome", "solved", "message"],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            move: { type: "integer", minimum: -1, maximum: 360 },
            vertex: { type: "string" },
            outcome: {
              type: "string",
              enum: ["solved", "trap", "wrong", "illegal"],
            },
            solved: { type: "boolean" },
            refusal: {
              type: "string",
              enum: ["ended", "invalid", "occupied", "liberties", "ko"],
            },
            message: { type: "string" },
            refutation: { type: "array", items: { type: "string" } },
            solutionLine: { type: "array", items: { type: "string" } },
          },
        },
        PositionRequest: {
          type: "object",
          required: ["size", "moves"],
          additionalProperties: false,
          properties: {
            size: ref("BoardSize"),
            moves: {
              type: "array",
              maxItems: 800,
              items: { type: "integer", minimum: -1, maximum: 360 },
            },
            handicap: { type: "integer", enum: [0, 2, 3, 4, 5, 6, 7, 8, 9] },
            komi: { type: "number", enum: [0.5, 6.5, 7.5] },
          },
        },
        EngineLine: {
          type: "object",
          required: ["move", "pv", "winrate", "score", "visits"],
          additionalProperties: false,
          properties: {
            move: { type: "integer" },
            pv: { type: "array", items: { type: "integer" } },
            winrate: { type: "number" },
            score: { type: "number" },
            visits: { type: "integer" },
          },
        },
        EngineVerdict: {
          type: "object",
          required: [
            "ply",
            "played",
            "best",
            "loss",
            "drop",
            "gap",
            "winrate",
            "score",
          ],
          additionalProperties: false,
          properties: {
            preWinrate: { type: "number" },
            ply: { type: "integer" },
            played: { type: "integer" },
            best: ref("EngineLine"),
            loss: { type: "number" },
            drop: { type: "number" },
            gap: { type: "number" },
            winrate: { type: "number" },
            score: { type: "number" },
          },
        },
        EngineReadResponse: {
          type: "object",
          required: ["winrate", "score", "visits", "lines"],
          additionalProperties: false,
          properties: {
            winrate: { type: "number" },
            score: { type: "number" },
            visits: { type: "integer" },
            lines: { type: "array", items: ref("EngineLine") },
            ownership: { type: "array", items: { type: "integer" } },
            game: {
              type: "object",
              required: ["move", "winrate", "score"],
              additionalProperties: false,
              properties: {
                move: { type: "integer" },
                winrate: { type: "number" },
                score: { type: "number" },
                final: { type: "boolean" },
              },
            },
            pass: { type: "number" },
          },
        },
        Allowance: {
          type: "object",
          required: ["priceUsd", "daily", "monthly"],
          additionalProperties: false,
          properties: {
            priceUsd: { type: "number" },
            daily: { type: "integer" },
            monthly: { type: "integer" },
          },
        },
        CoachingStatus: {
          type: "object",
          required: [
            "plan",
            "plans",
            "portal",
            "heavyDailyLimit",
            "heavyMonthlyLimit",
            "heavyLimit",
            "heavyUsed",
            "steppedDown",
            "status",
            "cancelAtPeriodEnd",
            "currentPeriodEnd",
            "priceUsd",
            "billingOn",
            "minuteLimit",
            "freeLimit",
            "freeUsed",
            "freeRemaining",
            "proDailyLimit",
            "proDailyUsed",
            "proMonthlyLimit",
            "proMonthlyUsed",
          ],
          additionalProperties: false,
          properties: {
            plan: { type: "string", enum: ["free", "pro", "master"] },
            plans: {
              type: "object",
              required: ["pro", "master"],
              additionalProperties: false,
              properties: {
                pro: ref("Allowance"),
                master: ref("Allowance"),
              },
            },
            portal: { type: "boolean" },
            heavyDailyLimit: { type: "integer" },
            heavyMonthlyLimit: { type: "integer" },
            heavyLimit: { type: "integer" },
            heavyUsed: { type: "integer" },
            steppedDown: { type: "boolean" },
            status: { type: ["string", "null"] },
            cancelAtPeriodEnd: { type: "boolean" },
            currentPeriodEnd: { type: ["integer", "null"] },
            priceUsd: { type: "number" },
            billingOn: { type: "boolean" },
            minuteLimit: { type: "integer" },
            freeLimit: { type: "integer" },
            freeUsed: { type: "integer" },
            freeRemaining: { type: "integer" },
            proDailyLimit: { type: "integer" },
            proDailyUsed: { type: "integer" },
            proMonthlyLimit: { type: "integer" },
            proMonthlyUsed: { type: "integer" },
          },
        },
        StoredGame: {
          type: "object",
          required: ["id", "mode", "pos", "updated"],
          additionalProperties: true,
          properties: {
            id: { type: "string" },
            mode: {
              type: "string",
              enum: ["solo", "local", "live", "correspondence"],
            },
            pos: {
              type: "object",
              required: ["size", "moves"],
              additionalProperties: false,
              properties: {
                size: ref("BoardSize"),
                moves: { type: "array", items: { type: "integer" } },
                handicap: { type: "integer" },
                komi: { type: "number" },
              },
            },
            side: ref("Color"),
            started: { type: "integer" },
            updated: { type: "integer" },
            resigned: ref("Color"),
            dead: { type: "array", items: { type: "integer" } },
          },
        },
        PuzzleProgressItem: {
          type: "object",
          required: ["id", "solved"],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            solved: { type: "boolean" },
            start: {
              type: "object",
              required: ["id", "theme", "first"],
              additionalProperties: false,
              properties: {
                id: { type: "string" },
                theme: { type: "string" },
                first: { type: "boolean" },
              },
            },
          },
        },
        PuzzleProgressUpdate: {
          type: "object",
          required: ["revision", "results"],
          additionalProperties: false,
          properties: {
            revision: { type: "integer", minimum: 0 },
            results: { type: "array", items: ref("PuzzleProgressItem") },
          },
        },
        PlacementCheckpoint: {
          type: "object",
          required: ["grade", "updated"],
          additionalProperties: false,
          properties: {
            grade: { type: "integer", minimum: -8, maximum: 29 },
            updated: { type: "integer", minimum: 1 },
          },
        },
        MeResponse: {
          type: "object",
          required: ["placement", "user", "coach", "coaching", "signIn"],
          additionalProperties: false,
          properties: {
            puzzles: ref("PuzzleProgressUpdate"),
            placement: {
              oneOf: [ref("PlacementCheckpoint"), { type: "null" }],
            },
            user: {
              oneOf: [
                {
                  type: "object",
                  required: ["id", "email", "since", "passkeys"],
                  additionalProperties: false,
                  properties: {
                    id: { type: "string" },
                    email: { type: ["string", "null"] },
                    since: { type: "integer" },
                    passkeys: { type: "integer" },
                  },
                },
                { type: "null" },
              ],
            },
            games: { type: "array", items: ref("StoredGame") },
            coach: { type: "boolean" },
            coaching: ref("CoachingStatus"),
            signIn: {
              type: "object",
              required: ["on", "email"],
              additionalProperties: false,
              properties: {
                on: { type: "boolean" },
                email: { type: "boolean" },
              },
            },
          },
        },
        ApiKeyMeta: {
          type: "object",
          required: ["id", "name", "start", "created", "used", "scopes"],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            name: { type: ["string", "null"] },
            start: { type: ["string", "null"] },
            created: { type: "integer" },
            used: { type: ["integer", "null"] },
            scopes: {
              type: "array",
              items: { type: "string", enum: ["profile", "games", "analysis"] },
            },
          },
        },
        ApiKeyCreated: {
          type: "object",
          required: ["id", "name", "start", "created", "used", "scopes", "key"],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            name: { type: ["string", "null"] },
            start: { type: ["string", "null"] },
            created: { type: "integer" },
            used: { type: ["integer", "null"] },
            scopes: {
              type: "array",
              items: { type: "string", enum: ["profile", "games", "analysis"] },
            },
            key: { type: "string" },
          },
        },
        V1IndexResponse: {
          type: "object",
          required: ["name", "about", "docs", "authentication", "endpoints"],
          additionalProperties: false,
          properties: {
            name: { type: "string" },
            about: { type: "string" },
            docs: { type: "string" },
            authentication: { type: "string" },
            endpoints: {
              type: "object",
              additionalProperties: { type: "string" },
            },
          },
        },
        V1MeResponse: {
          type: "object",
          required: ["id", "name", "email", "member_since", "rank", "games"],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            name: { type: ["string", "null"] },
            email: { type: ["string", "null"] },
            member_since: { type: ["string", "null"] },
            rank: {
              oneOf: [
                {
                  type: "object",
                  required: [
                    "label",
                    "settled",
                    "ranked_games",
                    "wins",
                    "losses",
                  ],
                  additionalProperties: false,
                  properties: {
                    label: { type: "string" },
                    settled: { type: "boolean" },
                    ranked_games: { type: "integer" },
                    wins: { type: "integer" },
                    losses: { type: "integer" },
                  },
                },
                { type: "null" },
              ],
            },
            games: {
              type: "object",
              required: [
                "total",
                "finished",
                "in_progress",
                "against_moku",
                "with_friends",
                "by_board_size",
              ],
              additionalProperties: false,
              properties: {
                total: { type: "integer" },
                finished: { type: "integer" },
                in_progress: { type: "integer" },
                against_moku: { type: "integer" },
                with_friends: { type: "integer" },
                by_board_size: {
                  type: "object",
                  required: ["9", "13", "19"],
                  additionalProperties: false,
                  properties: {
                    "9": { type: "integer" },
                    "13": { type: "integer" },
                    "19": { type: "integer" },
                  },
                },
              },
            },
          },
        },
        V1GameResult: {
          oneOf: [
            {
              type: "object",
              required: ["winner", "by", "margin", "text", "you_won"],
              additionalProperties: false,
              properties: {
                winner: { type: "string", enum: ["Black", "White"] },
                by: {
                  type: "string",
                  enum: ["points", "resignation", "time"],
                },
                margin: { type: ["number", "null"] },
                text: { type: "string" },
                you_won: { type: ["boolean", "null"] },
              },
            },
            { type: "null" },
          ],
        },
        V1GameSummary: {
          type: "object",
          required: [
            "id",
            "opponent",
            "board_size",
            "you_played",
            "status",
            "moves_played",
            "started_at",
            "updated_at",
            "result",
            "ranked",
            "rank_before",
            "rank_after",
            "rank_change_stones",
            "key_moments",
            "url",
          ],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            opponent: {
              type: "string",
              enum: [
                "Moku",
                "shared board",
                "friend, live",
                "friend, correspondence",
              ],
            },
            board_size: ref("BoardSize"),
            you_played: {
              type: "string",
              enum: ["Black", "White", "both colours"],
            },
            status: { type: "string", enum: ["in progress", "finished"] },
            moves_played: { type: "integer", minimum: 0 },
            started_at: { type: ["string", "null"] },
            updated_at: { type: ["string", "null"] },
            result: ref("V1GameResult"),
            ranked: { type: "boolean" },
            rank_before: { type: ["string", "null"] },
            rank_after: { type: ["string", "null"] },
            rank_change_stones: { type: ["number", "null"] },
            key_moments: { type: "integer", minimum: 0 },
            url: { type: "string" },
          },
        },
        V1GameDetail: {
          type: "object",
          required: [
            "id",
            "opponent",
            "board_size",
            "you_played",
            "status",
            "moves_played",
            "started_at",
            "updated_at",
            "result",
            "ranked",
            "rank_before",
            "rank_after",
            "rank_change_stones",
            "key_moments",
            "url",
            "rules",
            "moves",
            "sgf",
            "analysis",
          ],
          additionalProperties: false,
          properties: {
            id: { type: "string" },
            opponent: {
              type: "string",
              enum: [
                "Moku",
                "shared board",
                "friend, live",
                "friend, correspondence",
              ],
            },
            board_size: ref("BoardSize"),
            you_played: {
              type: "string",
              enum: ["Black", "White", "both colours"],
            },
            status: { type: "string", enum: ["in progress", "finished"] },
            moves_played: { type: "integer", minimum: 0 },
            started_at: { type: ["string", "null"] },
            updated_at: { type: ["string", "null"] },
            result: ref("V1GameResult"),
            ranked: { type: "boolean" },
            rank_before: { type: ["string", "null"] },
            rank_after: { type: ["string", "null"] },
            rank_change_stones: { type: ["number", "null"] },
            key_moments: { type: "integer", minimum: 0 },
            url: { type: "string" },
            rules: { type: "string" },
            moves: {
              type: "array",
              items: {
                type: "object",
                required: ["number", "colour", "point"],
                additionalProperties: false,
                properties: {
                  number: { type: "integer", minimum: 1 },
                  colour: { type: "string", enum: ["Black", "White"] },
                  point: { type: "string" },
                },
              },
            },
            sgf: { type: "string" },
            analysis: {
              oneOf: [
                { type: "string" },
                {
                  type: "object",
                  required: ["engine", "about", "key_moments"],
                  additionalProperties: false,
                  properties: {
                    engine: { type: "string" },
                    about: { type: "string" },
                    key_moments: {
                      type: "array",
                      items: {
                        type: "object",
                        required: [
                          "move_number",
                          "colour",
                          "played",
                          "engine_choice",
                          "points_lost",
                          "winrate_lost_percent",
                        ],
                        additionalProperties: false,
                        properties: {
                          move_number: { type: "integer", minimum: 1 },
                          colour: { type: "string", enum: ["Black", "White"] },
                          played: { type: "string" },
                          engine_choice: { type: "string" },
                          points_lost: { type: "number" },
                          winrate_lost_percent: { type: "integer" },
                        },
                      },
                    },
                  },
                },
              ],
            },
          },
        },
      },
    },
    paths: {
      "/api/health": {
        get: {
          operationId: "getHealth",
          summary: "Service health, release metadata, and API discovery links",
          description:
            "Returns HTTP 200 JSON with `ok: true`, package version, git release SHA, enabled optional integrations, and links to `/openapi.json` and `/llms.txt`.",
          tags: ["Discovery"],
          security: [],
          responses: {
            "200": {
              description: "Healthy service metadata.",
              headers: noStoreHeaders,
              content: jsonContent(ref("HealthResponse")),
            },
            "405": errorResponse("Method not allowed (use GET or HEAD)."),
          },
        },
      },
      "/openapi.json": {
        get: {
          operationId: "getOpenApiSpec",
          summary: "OpenAPI 3.1.0 specification",
          description: "Returns this OpenAPI 3.1.0 document as JSON.",
          tags: ["Discovery"],
          security: [],
          responses: {
            "200": {
              description: "OpenAPI 3.1.0 JSON specification.",
              headers: publicCacheHeaders,
              content: jsonContent({
                type: "object",
                required: ["openapi", "info", "paths"],
                additionalProperties: true,
                properties: {
                  openapi: { type: "string" },
                  info: { type: "object", additionalProperties: true },
                  paths: { type: "object", additionalProperties: true },
                },
              }),
            },
            "405": errorResponse("Method not allowed (use GET or HEAD)."),
          },
        },
      },
      "/llms.txt": {
        get: {
          operationId: "getLlmsGuide",
          summary: "Plain-text agent guide and curl workflows",
          description:
            "Returns a concise, copy-pasteable `text/plain; charset=utf-8` guide for autonomous agents.",
          tags: ["Discovery"],
          security: [],
          responses: {
            "200": {
              description: "Plain-text agent guide.",
              headers: publicCacheHeaders,
              content: {
                "text/plain": { schema: { type: "string" } },
              },
            },
            "405": errorResponse("Method not allowed (use GET or HEAD)."),
          },
        },
      },
      "/api/coach/usage": {
        get: {
          operationId: "getCoachUsage",
          summary: "Daily AI coach usage counters",
          description:
            "Returns aggregate daily coach call counts, model configuration, and benchmark link.",
          tags: ["Discovery"],
          security: [],
          responses: {
            "200": {
              description: "Daily coach usage statistics.",
              headers: noStoreHeaders,
              content: jsonContent(ref("CoachUsageResponse")),
            },
            "405": errorResponse("Method not allowed (use GET or HEAD)."),
          },
        },
      },
      "/api/events": {
        post: {
          operationId: "postTelemetryEvent",
          summary: "Record browser product event or uncaught client error",
          description:
            "Forwards closed-list product telemetry to PostHog or uncaught client errors to Sentry.",
          tags: ["Discovery"],
          security: [],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["event"],
              additionalProperties: true,
              properties: {
                event: { type: "string" },
                type: { type: "string" },
              },
            }),
          },
          responses: {
            "200": {
              description: "Delivery status map.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["delivered"],
                additionalProperties: false,
                properties: {
                  delivered: { type: "object", additionalProperties: true },
                },
              }),
            },
            "400": errorResponse("Malformed request payload."),
          },
        },
      },
      "/api/games": {
        post: {
          operationId: "createGame",
          summary: "Create a deterministic online Go match",
          description:
            "Creates a new Go match Durable Object and returns an 8-character invite code (`id`) and initial board state. The caller takes Black unless `color: 2` is specified.",
          tags: ["Games"],
          security: [{ seatBearer: [] }],
          requestBody: {
            required: true,
            content: jsonContent(ref("CreateGameRequest")),
          },
          responses: {
            "200": {
              description: "Created match state.",
              headers: noStoreHeaders,
              content: jsonContent(ref("OnlineGame")),
            },
            "400": errorResponse(
              "Invalid board size, mode, handicap, komi, or color.",
            ),
            "401": errorResponse(
              "Missing or malformed 64-hex seat Bearer token.",
            ),
          },
        },
      },
      "/api/games/{code}": {
        parameters: [matchCodeParam],
        get: {
          operationId: "getGame",
          summary: "Read current match state",
          description:
            "Returns the current board, move list, turn, captures, and clock deadline for a seated player.",
          tags: ["Games"],
          security: [{ seatBearer: [] }],
          responses: {
            "200": {
              description: "Current match state.",
              headers: noStoreHeaders,
              content: jsonContent(ref("OnlineGame")),
            },
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "403": errorResponse("Caller does not hold a seat in this match."),
            "404": errorResponse("No match found for this code."),
          },
        },
      },
      "/api/games/{code}/join": {
        parameters: [matchCodeParam],
        post: {
          operationId: "joinGame",
          summary: "Join an open match seat",
          description:
            "Claims the remaining Black or White seat and starts the server-side move clock. Idempotent if the caller already holds a seat.",
          tags: ["Games"],
          security: [{ seatBearer: [] }],
          requestBody: {
            required: false,
            content: jsonContent({
              type: "object",
              additionalProperties: false,
              properties: {},
            }),
          },
          responses: {
            "200": {
              description: "Updated match state after joining.",
              headers: noStoreHeaders,
              content: jsonContent(ref("OnlineGame")),
            },
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "403": errorResponse("Match already has two seated players."),
            "404": errorResponse("No match found for this code."),
          },
        },
      },
      "/api/games/{code}/move": {
        parameters: [matchCodeParam],
        post: {
          operationId: "submitGameMove",
          summary: "Submit a move, pass, or resignation",
          description:
            'Applies one legal move (`0..size*size-1`, Go vertex like `"E5"`, `-1` / `"pass"`, or `"resign"`). Requires exact `ply` matching `pos.moves.length`. Enforces area rules, no suicide, and positional superko deterministically.',
          tags: ["Games"],
          security: [{ seatBearer: [] }],
          requestBody: {
            required: true,
            content: jsonContent(ref("SubmitMoveRequest")),
          },
          responses: {
            "200": {
              description: "Updated match state.",
              headers: noStoreHeaders,
              content: jsonContent(ref("OnlineGame")),
            },
            "400": errorResponse(
              "Illegal move, out-of-range point, suicide, or positional superko violation.",
            ),
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "403": errorResponse("Caller is not seated in this match."),
            "404": errorResponse("No match found for this code."),
            "409": errorResponse(
              "Game already ended, opponent not yet joined, wrong turn, or stale ply.",
            ),
          },
        },
      },
      "/api/games/{code}/legal": {
        parameters: [matchCodeParam],
        get: {
          operationId: "getGameLegalState",
          summary: "Inspect deterministic board and legal moves",
          description:
            "Returns the current board, turn, ko ban, and full list of legal moves as both integer indices (`legalMoves`) and Go coordinates (`legalVertices`). Returns empty legal lists before join or once finished.",
          tags: ["Games"],
          security: [{ seatBearer: [] }],
          responses: {
            "200": {
              description: "Deterministic legal state snapshot.",
              headers: noStoreHeaders,
              content: jsonContent(ref("LegalStateResponse")),
            },
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "403": errorResponse("Caller is not seated in this match."),
            "404": errorResponse("No match found for this code."),
          },
        },
      },
      "/api/games/{code}/score": {
        parameters: [matchCodeParam],
        get: {
          operationId: "getGameScore",
          summary: "Read deterministic Chinese area score",
          description:
            "Computes exact Chinese area scoring (surviving stones + surrounded territory + komi) and final match outcome (by points, resignation, or timeout) without requiring KataGo.",
          tags: ["Games"],
          security: [{ seatBearer: [] }],
          responses: {
            "200": {
              description: "Deterministic area score and match result.",
              headers: noStoreHeaders,
              content: jsonContent(ref("GameScoreResponse")),
            },
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "403": errorResponse("Caller is not seated in this match."),
            "404": errorResponse("No match found for this code."),
          },
        },
        post: {
          operationId: "scoreGameWithDeadStones",
          summary: "Compute deterministic area score with dead stone removals",
          description:
            "Computes Chinese area scoring on a copy of the current match board after removing optional agreed `dead` stone indices or Go vertices.",
          tags: ["Games"],
          security: [{ seatBearer: [] }],
          requestBody: {
            required: false,
            content: jsonContent(ref("ScoreGameRequest")),
          },
          responses: {
            "200": {
              description: "Deterministic area score after dead stone removal.",
              headers: noStoreHeaders,
              content: jsonContent(ref("GameScoreResponse")),
            },
            "400": errorResponse("Invalid or empty dead-stone coordinate."),
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "403": errorResponse("Caller is not seated in this match."),
            "404": errorResponse("No match found for this code."),
          },
        },
      },
      "/api/puzzles": {
        get: {
          operationId: "listPuzzles",
          summary: "List deterministic spoiler-free Go puzzles",
          description:
            "Lists Learn exercises and KataGo-verified puzzles with rank tier and tactical theme facets. Solutions are never exposed here.",
          tags: ["Puzzles"],
          security: [],
          parameters: [
            {
              name: "tier",
              in: "query",
              required: false,
              description:
                "Filter by tier (`learn`, `beginner`, `25k`, `15k`, `10k`, `5k`, `1k`, `3d+`).",
              schema: { type: "string" },
            },
            {
              name: "theme",
              in: "query",
              required: false,
              description:
                "Filter by tactical theme (e.g. `atari-capture`, `life-and-death`, `learn`).",
              schema: { type: "string" },
            },
            {
              name: "size",
              in: "query",
              required: false,
              description: "Filter by board size (`9`, `13`, or `19`).",
              schema: ref("BoardSize"),
            },
            {
              name: "limit",
              in: "query",
              required: false,
              description: "Page size (1–100, default 24).",
              schema: {
                type: "integer",
                minimum: 1,
                maximum: 100,
                default: 24,
              },
            },
            {
              name: "offset",
              in: "query",
              required: false,
              description: "Zero-based pagination offset (default 0).",
              schema: { type: "integer", minimum: 0, default: 0 },
            },
          ],
          responses: {
            "200": {
              description: "Spoiler-free paginated puzzle list.",
              headers: noStoreHeaders,
              content: jsonContent(ref("PuzzleListResponse")),
            },
            "400": errorResponse("Invalid query parameter."),
          },
        },
      },
      "/api/puzzles/{id}": {
        parameters: [puzzleIdParam],
        get: {
          operationId: "getPuzzle",
          summary: "Get a spoiler-free puzzle position and legal moves",
          description:
            "Returns the puzzle prompt, board stones, and legal moves without revealing the solution.",
          tags: ["Puzzles"],
          security: [],
          responses: {
            "200": {
              description: "Spoiler-free puzzle board state.",
              headers: noStoreHeaders,
              content: jsonContent(ref("PuzzleDetailResponse")),
            },
            "404": errorResponse("Puzzle not found."),
          },
        },
      },
      "/api/puzzles/{id}/hint": {
        parameters: [puzzleIdParam],
        get: {
          operationId: "getPuzzleHint",
          summary: "Get a puzzle hint (or explicitly reveal the answer)",
          description:
            "Returns the tactical theme and board region without spoiling the coordinate unless `?reveal=true` is passed.",
          tags: ["Puzzles"],
          security: [],
          parameters: [
            {
              name: "reveal",
              in: "query",
              required: false,
              description: "Set `true` to also reveal the solution coordinate.",
              schema: { type: "boolean", default: false },
            },
          ],
          responses: {
            "200": {
              description: "Hint and optional revealed answer.",
              headers: noStoreHeaders,
              content: jsonContent(ref("PuzzleHintResponse")),
            },
            "404": errorResponse("Puzzle not found."),
          },
        },
      },
      "/api/puzzles/{id}/attempt": {
        parameters: [puzzleIdParam],
        post: {
          operationId: "attemptPuzzle",
          summary: "Submit a deterministic move attempt on a puzzle",
          description:
            'Checks a board index or Go coordinate (`"E4"`) against the puzzle rules and KataGo-verified solution/traps. Reveals `solutionLine` only when `solved: true`.',
          tags: ["Puzzles"],
          security: [],
          requestBody: {
            required: true,
            content: jsonContent(ref("PuzzleAttemptRequest")),
          },
          responses: {
            "200": {
              description:
                "Attempt verdict (`solved`, `trap`, `wrong`, or `illegal`).",
              headers: noStoreHeaders,
              content: jsonContent(ref("PuzzleAttemptResponse")),
            },
            "400": errorResponse("Invalid JSON body or off-board coordinate."),
            "404": errorResponse("Puzzle not found."),
          },
        },
      },
      "/api/moku/wake": {
        post: {
          operationId: "wakeEngine",
          summary: "Warm up the KataGo container",
          description:
            "Sends a wake signal to the KataGo Engine Durable Object.",
          tags: ["Engine"],
          security: [{ seatBearer: [] }],
          responses: {
            "200": {
              description: "Engine ready status.",
              content: jsonContent({
                type: "object",
                additionalProperties: true,
              }),
            },
            "401": errorResponse("Missing or malformed seat Bearer token."),
          },
        },
      },
      "/api/moku/move": {
        post: {
          operationId: "requestEngineMove",
          summary: "Ask KataGo for Moku's next move at a target rank",
          description:
            "Runs KataGo human-style move selection for the given position and returns Moku's move plus a verdict on the player's previous move.",
          tags: ["Engine"],
          security: [{ seatBearer: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["size", "moves"],
              additionalProperties: false,
              properties: {
                size: ref("BoardSize"),
                moves: { type: "array", items: { type: "integer" } },
                handicap: { type: "integer" },
                komi: { type: "number" },
                grade: {
                  type: "number",
                  description: "Target opponent strength grade.",
                },
              },
            }),
          },
          responses: {
            "200": {
              description: "Selected move and optional verdict.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["move"],
                additionalProperties: false,
                properties: {
                  move: { type: "integer" },
                  you: ref("EngineVerdict"),
                },
              }),
            },
            "400": errorResponse("Invalid position."),
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "409": errorResponse("Game already ended."),
            "429": errorResponse("Rate limited."),
            "503": errorResponse("KataGo engine unavailable."),
          },
        },
      },
      "/api/moku/ask": {
        post: {
          operationId: "askEngineRead",
          summary: "Get canonical KataGo reading and top candidate lines",
          description:
            "Returns winrate, score lead, ownership map, and top candidate variations.",
          tags: ["Engine"],
          security: [{ seatBearer: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["size", "moves"],
              additionalProperties: false,
              properties: {
                size: ref("BoardSize"),
                moves: { type: "array", items: { type: "integer" } },
                handicap: { type: "integer" },
                komi: { type: "number" },
                next: {
                  type: "integer",
                  description:
                    "Optional played move to compare against the top line.",
                },
              },
            }),
          },
          responses: {
            "200": {
              description: "Canonical KataGo reading.",
              headers: noStoreHeaders,
              content: jsonContent(ref("EngineReadResponse")),
            },
            "400": errorResponse("Invalid position."),
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "409": errorResponse("Game already ended."),
            "429": errorResponse("Rate limited."),
            "503": errorResponse("KataGo engine unavailable."),
          },
        },
      },
      "/api/moku/score": {
        post: {
          operationId: "requestEngineOwnershipScore",
          summary: "Request KataGo ownership map after two passes",
          description:
            "Reads ownership for a position ending in two consecutive passes.",
          tags: ["Engine"],
          security: [{ seatBearer: [] }],
          requestBody: {
            required: true,
            content: jsonContent(ref("PositionRequest")),
          },
          responses: {
            "200": {
              description: "Per-intersection ownership vector in [-1, 1].",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["ownership"],
                additionalProperties: false,
                properties: {
                  ownership: { type: "array", items: { type: "number" } },
                },
              }),
            },
            "400": errorResponse(
              "Invalid position or fewer than two consecutive passes.",
            ),
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "429": errorResponse("Rate limited."),
            "503": errorResponse("KataGo engine unavailable."),
          },
        },
      },
      "/api/moku/explain": {
        post: {
          operationId: "explainMoveOrHint",
          summary:
            "Request grounded AI coach commentary on a move or live hint",
          description:
            "Generates a KataGo-grounded coaching explanation (JSON or SSE when `stream: true` or `Accept: text/event-stream`).",
          tags: ["Engine"],
          security: [{ seatBearer: [] }, { seatBearer: [], sessionCookie: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["size", "moves"],
              additionalProperties: true,
              properties: {
                size: ref("BoardSize"),
                moves: { type: "array", items: { type: "integer" } },
                handicap: { type: "integer" },
                komi: { type: "number" },
                played: { type: "integer" },
                voice: { type: "string", enum: ["key", "coach"] },
                stream: { type: "boolean" },
                passive: { type: "boolean" },
                level: { type: "number" },
                grade: { type: "number" },
                game: { type: "string" },
              },
            }),
          },
          responses: {
            "200": {
              description:
                "Coach reply and updated coaching quota status (or SSE event stream).",
              headers: noStoreHeaders,
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    required: ["text"],
                    additionalProperties: false,
                    properties: {
                      text: { type: ["string", "null"] },
                      code: { type: "string" },
                      notice: { type: "string" },
                      resetAt: { type: "string" },
                      coaching: ref("CoachingStatus"),
                    },
                  },
                },
                "text/event-stream": {
                  schema: { type: "string" },
                },
              },
            },
            "400": errorResponse("Invalid position."),
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "429": errorResponse("Rate limited."),
          },
        },
      },
      "/api/moku/follow": {
        post: {
          operationId: "askFollowUpQuestion",
          summary: "Ask a grounded follow-up question or full-game review",
          description:
            "Tests a variation line against KataGo or produces a Pro/Master full-game review (`gameSoFar: true`).",
          tags: ["Engine"],
          security: [{ seatBearer: [] }, { seatBearer: [], sessionCookie: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["size", "moves"],
              additionalProperties: true,
              properties: {
                size: ref("BoardSize"),
                moves: { type: "array", items: { type: "integer" } },
                handicap: { type: "integer" },
                komi: { type: "number" },
                gameSoFar: { type: "boolean" },
                question: { type: "string", maxLength: 180 },
                previous: { type: "string", maxLength: 180 },
                recommended: { type: "integer" },
                played: { type: "integer" },
                selected: { type: "array", items: { type: "integer" } },
                direct: { type: "array", items: { type: "string" } },
                dead: { type: "array", items: { type: "integer" } },
              },
            }),
          },
          responses: {
            "200": {
              description:
                "Verified follow-up line comparison and coach explanation.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["text", "coaching"],
                additionalProperties: true,
                properties: {
                  text: { type: ["string", "null"] },
                  coaching: ref("CoachingStatus"),
                },
              }),
            },
            "400": errorResponse("Invalid position or follow-up payload."),
            "401": errorResponse("Missing or malformed seat Bearer token."),
            "402": errorResponse("Paid coaching plan required."),
            "409": errorResponse("Game already ended."),
            "422": errorResponse("Guardrail declined off-topic question."),
            "429": errorResponse("Rate or fair-use limit reached."),
            "503": errorResponse("Coach or engine unavailable."),
          },
        },
      },
      "/api/me": {
        get: {
          operationId: "getMe",
          summary:
            "Read guest/session status, synced games, puzzles, and coaching quota",
          description:
            "Works for guests (returns `user: null` and trial coaching status) and signed-in players (returns user profile, placement checkpoint, games updated since `since`, and puzzle progress since `puzzlesSince`).",
          tags: ["Account"],
          security: [{ seatBearer: [] }, { seatBearer: [], sessionCookie: [] }],
          parameters: [
            {
              name: "since",
              in: "query",
              required: false,
              description: "Return games with `updated > since` (epoch ms).",
              schema: { type: "integer", minimum: 0 },
            },
            {
              name: "puzzlesSince",
              in: "query",
              required: false,
              description:
                "Return puzzle progress with `revision > puzzlesSince`.",
              schema: { type: "integer", minimum: 0 },
            },
          ],
          responses: {
            "200": {
              description: "Current guest or account state.",
              headers: {
                ...noStoreHeaders,
                "Set-Cookie": headerRef("SetTrialCookie"),
              },
              content: jsonContent(ref("MeResponse")),
            },
            "401": errorResponse("Missing or malformed seat Bearer token."),
          },
        },
      },
      "/api/me/games": {
        put: {
          operationId: "syncGames",
          summary: "Upload and merge player games",
          description:
            "Merges up to 400 game records into the signed-in account; newer `updated` timestamps win per game.",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          parameters: [accountHeaderParam(false)],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["games"],
              additionalProperties: false,
              properties: {
                games: {
                  type: "array",
                  maxItems: 400,
                  items: ref("StoredGame"),
                },
              },
            }),
          },
          responses: {
            "200": {
              description: "Games stored.",
              headers: noStoreHeaders,
              content: jsonContent(ref("OkResponse")),
            },
            "400": errorResponse("Invalid request body."),
            "401": errorResponse("Sign in required."),
            "409": errorResponse("x-moku-account mismatch."),
          },
        },
      },
      "/api/me/puzzles": {
        put: {
          operationId: "syncPuzzleProgress",
          summary: "Upload and merge signed-in puzzle progress",
          description:
            "Merges up to 500 puzzle outcomes monotonically (solved sticks; first-try outcome sticks). Requires `x-moku-account` header matching the signed-in user ID.",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          parameters: [
            accountHeaderParam(true),
            {
              name: "puzzlesSince",
              in: "query",
              required: false,
              schema: { type: "integer", minimum: 0 },
            },
          ],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["results"],
              additionalProperties: false,
              properties: {
                results: {
                  type: "array",
                  minItems: 1,
                  maxItems: 500,
                  items: ref("PuzzleProgressItem"),
                },
              },
            }),
          },
          responses: {
            "200": {
              description: "Updated puzzle progress delta.",
              headers: noStoreHeaders,
              content: jsonContent(ref("PuzzleProgressUpdate")),
            },
            "400": errorResponse(
              "Missing x-moku-account header or invalid puzzle progress payload.",
            ),
            "401": errorResponse("Sign in required."),
            "409": errorResponse("x-moku-account mismatch."),
          },
        },
      },
      "/api/me/placement": {
        put: {
          operationId: "savePlacement",
          summary: "Save rank placement checkpoint",
          description:
            "Stores a signed-in player's rank placement checkpoint if newer than the current one.",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          parameters: [accountHeaderParam(false)],
          requestBody: {
            required: true,
            content: jsonContent(ref("PlacementCheckpoint")),
          },
          responses: {
            "200": {
              description: "Checkpoint saved.",
              headers: noStoreHeaders,
              content: jsonContent(ref("OkResponse")),
            },
            "400": errorResponse("Invalid placement checkpoint."),
            "401": errorResponse("Sign in required."),
            "409": errorResponse("x-moku-account mismatch."),
          },
        },
      },
      "/api/me/habits": {
        get: {
          operationId: "getHabits",
          summary: "Inspect recurring habit evidence across finished games",
          description:
            "Returns deterministic recurring pattern observations across the player's stored games (free).",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          parameters: [accountHeaderParam(false)],
          responses: {
            "200": {
              description: "Habit evidence report.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["games", "patterns"],
                additionalProperties: true,
                properties: {
                  games: { type: "integer" },
                  patterns: {
                    type: "array",
                    items: {
                      type: "object",
                      required: ["title", "games", "examples"],
                      additionalProperties: false,
                      properties: {
                        title: { type: "string" },
                        games: { type: "integer" },
                        examples: {
                          type: "array",
                          items: { type: "object", additionalProperties: true },
                        },
                      },
                    },
                  },
                },
              }),
            },
            "401": errorResponse("Sign in required."),
            "409": errorResponse("x-moku-account mismatch."),
          },
        },
        post: {
          operationId: "requestHabitPractice",
          summary:
            "Ask Moku's coach to pick a practice focus from recurring habits",
          description:
            "Spends one coaching reply when repeating patterns exist and returns a focus + practice suggestion.",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          parameters: [accountHeaderParam(false)],
          responses: {
            "200": {
              description:
                "Habit report with optional coaching focus/practice.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["games", "patterns"],
                additionalProperties: true,
                properties: {
                  games: { type: "integer" },
                  patterns: {
                    type: "array",
                    items: { type: "object", additionalProperties: true },
                  },
                  coaching: ref("CoachingStatus"),
                  focus: { type: "integer" },
                  practice: { type: "string" },
                  notice: { type: "string" },
                },
              }),
            },
            "401": errorResponse("Sign in required."),
            "409": errorResponse("Games changed or x-moku-account mismatch."),
          },
        },
      },
      "/api/me/leave": {
        post: {
          operationId: "signOutMe",
          summary: "Unbind current seat and sign out",
          description:
            "Unlinks the current browser seat from the account and clears the Better Auth session cookie.",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          parameters: [accountHeaderParam(false)],
          responses: {
            "200": {
              description: "Signed out.",
              headers: {
                ...noStoreHeaders,
                "Set-Cookie": headerRef("SetSessionCookie"),
              },
              content: jsonContent(ref("OkResponse")),
            },
            "401": errorResponse("Sign in required."),
            "409": errorResponse("x-moku-account mismatch."),
          },
        },
      },
      "/api/me/keys": {
        get: {
          operationId: "listApiKeys",
          summary: "List personal API keys",
          description:
            "Returns metadata and scopes for the signed-in player's personal API keys (secrets are never returned again).",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          parameters: [accountHeaderParam(false)],
          responses: {
            "200": {
              description: "Personal API key list.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["keys"],
                additionalProperties: false,
                properties: {
                  keys: { type: "array", items: ref("ApiKeyMeta") },
                },
              }),
            },
            "401": errorResponse("Sign in required."),
          },
        },
        post: {
          operationId: "createApiKey",
          summary: "Create a scoped personal API key",
          description:
            "Creates a read-only personal API key (`moku_...`) for `/api/v1/*`. Maximum 10 keys per account. The `analysis` scope requires `games`.",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          parameters: [accountHeaderParam(false)],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["name", "scopes"],
              additionalProperties: false,
              properties: {
                name: { type: "string", minLength: 1, maxLength: 32 },
                scopes: {
                  type: "array",
                  minItems: 1,
                  items: {
                    type: "string",
                    enum: ["profile", "games", "analysis"],
                  },
                },
              },
            }),
          },
          responses: {
            "200": {
              description: "Newly created API key (secret returned once).",
              headers: noStoreHeaders,
              content: jsonContent(ref("ApiKeyCreated")),
            },
            "400": errorResponse("Invalid key name or scopes."),
            "401": errorResponse("Sign in required."),
            "409": errorResponse("Key limit (10) reached or account mismatch."),
          },
        },
      },
      "/api/me/keys/{id}": {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            description: "Personal API key ID.",
            schema: { type: "string", pattern: "^[\\w-]{1,64}$" },
          },
          accountHeaderParam(false),
        ],
        delete: {
          operationId: "revokeApiKey",
          summary: "Revoke a personal API key",
          description: "Immediately revokes the specified personal API key.",
          tags: ["Account"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          responses: {
            "200": {
              description: "Key revoked.",
              headers: noStoreHeaders,
              content: jsonContent(ref("OkResponse")),
            },
            "401": errorResponse("Sign in required."),
          },
        },
      },
      "/api/v1": {
        get: {
          operationId: "getPersonalApiIndex",
          summary: "Personal API v1 discovery index",
          description:
            "Public JSON index describing Moku's read-only personal API endpoints and scopes.",
          tags: ["Personal API v1"],
          security: [],
          responses: {
            "200": {
              description: "Personal API v1 index.",
              headers: noStoreHeaders,
              content: jsonContent(ref("V1IndexResponse")),
            },
            "405": v1ErrorResponse("This API is read-only. Use GET."),
            "503": errorResponse(
              "Sign-in is not configured on this deployment.",
            ),
          },
        },
      },
      "/api/v1/me": {
        get: {
          operationId: "getPersonalProfile",
          summary: "Read player profile, rank, and game counts",
          description: "Requires a personal API key with the `profile` scope.",
          tags: ["Personal API v1"],
          security: [{ personalApiKey: [] }],
          responses: {
            "200": {
              description: "Player profile and standing.",
              headers: noStoreHeaders,
              content: jsonContent(ref("V1MeResponse")),
            },
            "401": v1ErrorResponse("Missing or invalid API key."),
            "403": v1ErrorResponse("Key lacks the `profile` scope."),
            "429": v1ErrorResponse("Key rate limit exceeded (120 req/min)."),
            "503": errorResponse("Sign-in is not configured."),
          },
        },
      },
      "/api/v1/games": {
        get: {
          operationId: "listPersonalGames",
          summary: "List player's game history",
          description:
            "Paginated game history, newest first. Requires a personal API key with the `games` scope.",
          tags: ["Personal API v1"],
          security: [{ personalApiKey: [] }],
          parameters: [
            {
              name: "limit",
              in: "query",
              required: false,
              schema: {
                type: "integer",
                minimum: 1,
                maximum: 100,
                default: 20,
              },
            },
            {
              name: "cursor",
              in: "query",
              required: false,
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": {
              description: "Paginated personal game history.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["games", "total", "next_cursor"],
                additionalProperties: false,
                properties: {
                  games: { type: "array", items: ref("V1GameSummary") },
                  total: { type: "integer" },
                  next_cursor: { type: ["string", "null"] },
                },
              }),
            },
            "401": v1ErrorResponse("Missing or invalid API key."),
            "403": v1ErrorResponse("Key lacks the `games` scope."),
            "405": v1ErrorResponse("This API is read-only. Use GET."),
            "429": v1ErrorResponse("Rate limit exceeded."),
            "503": errorResponse("Sign-in is not configured."),
          },
        },
      },
      "/api/v1/games/{id}": {
        parameters: [
          {
            name: "id",
            in: "path",
            required: true,
            description: "Game ID.",
            schema: { type: "string", pattern: "^[\\w-]{1,64}$" },
          },
        ],
        get: {
          operationId: "getPersonalGame",
          summary:
            "Read one game in full (moves, SGF, optional KataGo analysis)",
          description:
            "Requires `games` scope; includes full KataGo `analysis.key_moments` when the key also holds the `analysis` scope.",
          tags: ["Personal API v1"],
          security: [{ personalApiKey: [] }],
          responses: {
            "200": {
              description: "Full game record with moves, SGF, and analysis.",
              headers: noStoreHeaders,
              content: jsonContent(ref("V1GameDetail")),
            },
            "401": v1ErrorResponse("Missing or invalid API key."),
            "403": v1ErrorResponse("Key lacks the `games` scope."),
            "404": v1ErrorResponse("Game not found."),
            "405": v1ErrorResponse("This API is read-only. Use GET."),
            "429": v1ErrorResponse("Rate limit exceeded."),
            "503": errorResponse("Sign-in is not configured."),
          },
        },
      },
      "/api/billing/checkout": {
        post: {
          operationId: "createBillingCheckout",
          summary:
            "Open Stripe Checkout (or Billing Portal for existing subscribers)",
          description:
            "Creates a Stripe Checkout session for Moku Pro or Master, or redirects existing subscribers to the Stripe Portal.",
          tags: ["Billing"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["plan"],
              additionalProperties: false,
              properties: {
                plan: { type: "string", enum: ["pro", "master"] },
              },
            }),
          },
          responses: {
            "200": {
              description: "Stripe Checkout or Portal URL.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["url"],
                additionalProperties: true,
                properties: {
                  url: { type: "string" },
                  portal: { type: "boolean" },
                },
              }),
            },
            "400": errorResponse("Invalid plan."),
            "401": errorResponse("Sign in required."),
            "409": errorResponse("Checkout already in progress."),
            "503": errorResponse("Billing not configured."),
          },
        },
      },
      "/api/billing/portal": {
        post: {
          operationId: "createBillingPortal",
          summary: "Open Stripe Billing Portal",
          description:
            "Returns a Stripe Billing Portal session URL for managing an existing subscription.",
          tags: ["Billing"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          responses: {
            "200": {
              description: "Portal URL.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["url", "portal"],
                additionalProperties: false,
                properties: {
                  url: { type: "string" },
                  portal: { type: "boolean", const: true },
                },
              }),
            },
            "401": errorResponse("Sign in required."),
            "404": errorResponse("No billing profile for this account."),
            "503": errorResponse("Billing portal not configured."),
          },
        },
      },
      "/api/billing/cancel": {
        post: {
          operationId: "cancelBillingSubscription",
          summary: "Open Stripe Billing Portal to cancel subscription",
          description: "Delegates cancellation to Stripe Billing Portal.",
          tags: ["Billing"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          responses: {
            "200": {
              description: "Portal URL.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["url", "portal"],
                additionalProperties: false,
                properties: {
                  url: { type: "string" },
                  portal: { type: "boolean", const: true },
                },
              }),
            },
            "401": errorResponse("Sign in required."),
            "404": errorResponse("No billing profile found."),
          },
        },
      },
      "/api/billing/resume": {
        post: {
          operationId: "resumeBillingSubscription",
          summary: "Open Stripe Billing Portal to resume subscription",
          description:
            "Delegates subscription resumption to Stripe Billing Portal.",
          tags: ["Billing"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          responses: {
            "200": {
              description: "Portal URL.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["url", "portal"],
                additionalProperties: false,
                properties: {
                  url: { type: "string" },
                  portal: { type: "boolean", const: true },
                },
              }),
            },
            "401": errorResponse("Sign in required."),
            "404": errorResponse("No billing profile found."),
          },
        },
      },
      "/api/billing/refresh": {
        post: {
          operationId: "refreshBillingSubscription",
          summary: "Reconcile subscription state from Stripe",
          description:
            "Refreshes the linked Stripe subscription and returns updated coaching status.",
          tags: ["Billing"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          responses: {
            "200": {
              description: "Updated coaching status.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["ok", "coaching"],
                additionalProperties: false,
                properties: {
                  ok: { type: "boolean" },
                  coaching: ref("CoachingStatus"),
                },
              }),
            },
            "401": errorResponse("Sign in required."),
            "404": errorResponse("No linked subscription."),
          },
        },
      },
      "/api/billing/confirm": {
        post: {
          operationId: "confirmBillingCheckout",
          summary: "Confirm a completed Stripe Checkout session",
          description:
            "Verifies the Checkout session ID with Stripe and updates coaching status.",
          tags: ["Billing"],
          security: [{ seatBearer: [], sessionCookie: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["sessionId"],
              additionalProperties: false,
              properties: {
                sessionId: { type: "string" },
              },
            }),
          },
          responses: {
            "200": {
              description: "Confirmation status and updated coaching status.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["ok", "coaching"],
                additionalProperties: false,
                properties: {
                  ok: { type: "boolean" },
                  coaching: ref("CoachingStatus"),
                },
              }),
            },
            "400": errorResponse("Missing checkout session."),
            "401": errorResponse("Sign in required."),
          },
        },
      },
      "/api/billing/webhook": {
        post: {
          operationId: "handleStripeWebhook",
          summary: "Receive signed Stripe billing webhook events",
          description:
            "Validates `stripe-signature` and reconciles subscription lifecycle events.",
          tags: ["Billing"],
          security: [{ stripeSignature: [] }],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              additionalProperties: true,
            }),
          },
          responses: {
            "200": {
              description: "Webhook processed.",
              headers: noStoreHeaders,
              content: jsonContent({
                type: "object",
                required: ["received", "event"],
                additionalProperties: false,
                properties: {
                  received: { type: "boolean", const: true },
                  event: { type: "string" },
                },
              }),
            },
            "400": errorResponse("Invalid signature or payload."),
            "413": errorResponse("Payload too large."),
            "503": errorResponse("Webhook secret not configured."),
          },
        },
      },
      "/api/auth/sign-in/magic-link": {
        post: {
          operationId: "requestMagicLink",
          summary: "Request a one-time email sign-in link",
          description:
            "Sends a one-time sign-in link via Better Auth magic-link plugin.",
          tags: ["Auth"],
          security: [],
          requestBody: {
            required: true,
            content: jsonContent({
              type: "object",
              required: ["email"],
              additionalProperties: false,
              properties: {
                email: { type: "string", format: "email" },
                callbackURL: { type: "string" },
              },
            }),
          },
          responses: {
            "200": {
              description: "Sign-in email queued.",
              content: jsonContent({
                type: "object",
                additionalProperties: true,
              }),
            },
            "400": errorResponse("Invalid email."),
            "429": errorResponse("Rate limited."),
            "503": errorResponse("Sign-in not configured."),
          },
        },
      },
      "/api/auth/get-session": {
        get: {
          operationId: "getAuthSession",
          summary: "Read current Better Auth session",
          description:
            "Returns the active Better Auth session and user, or `null` when signed out.",
          tags: ["Auth"],
          security: [],
          responses: {
            "200": {
              description: "Session object or null.",
              content: jsonContent({
                oneOf: [
                  { type: "object", additionalProperties: true },
                  { type: "null" },
                ],
              }),
            },
            "400": errorResponse("Invalid session request."),
            "503": errorResponse("Sign-in not configured."),
          },
        },
      },
      "/api/auth/sign-out": {
        post: {
          operationId: "postAuthSignOut",
          summary: "Sign out Better Auth session",
          description: "Invalidates the current Better Auth session cookie.",
          tags: ["Auth"],
          security: [{ sessionCookie: [] }],
          responses: {
            "200": {
              description: "Signed out.",
              content: jsonContent({
                type: "object",
                additionalProperties: true,
              }),
            },
            "400": errorResponse("Invalid origin or CSRF validation failure."),
            "503": errorResponse("Sign-in not configured."),
          },
        },
      },
    },
  };
}

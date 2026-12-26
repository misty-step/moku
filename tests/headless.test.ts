import { strict as assert } from "node:assert";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import pkg from "../package.json" with { type: "json" };
import beginnerFile from "../data/puzzles/beginner.json" with { type: "json" };
import worker, { Match } from "../src/worker";
import { d1 } from "./d1";

const ORIGIN = "https://moku.test";
const SEAT_BLACK = "1".repeat(64);
const SEAT_WHITE = "2".repeat(64);
const SEAT_OUTSIDER = "3".repeat(64);

function harness() {
  const rooms = new Map<string, DatabaseSync>();
  const inbox: { to: string; text: string }[] = [];
  const env = {
    REVISION: "test-sha-0170",
    ORIGIN,
    DB: d1(),
    BETTER_AUTH_SECRET: "k7Qm2xV9pL4tR8wZ1nB6cY3hJ5dF0gSaUeXoIrTyWv",
    EMAIL: { send: async (m: { to: string; text: string }) => inbox.push(m) },
    EMAIL_FROM: "moku@forms.example",
    LIMIT: { limit: async () => ({ success: true }) },
    COACH_LIMIT: { limit: async () => ({ success: true }) },
    MATCHES: {
      getByName(id: string) {
        const db = rooms.get(id) ?? new DatabaseSync(":memory:");
        rooms.set(id, db);
        const sql = {
          exec(query: string, ...args: string[]) {
            const rows = db.prepare(query).all(...args);
            return { toArray: () => rows };
          },
        };
        return {
          fetch(url: string, options: RequestInit) {
            const match = new Match({
              storage: { sql },
            } as unknown as DurableObjectState);
            return match.fetch(new Request(url, options));
          },
        };
      },
    },
  } as unknown as Parameters<typeof worker.fetch>[1];
  const ctx = { waitUntil() {} } as unknown as ExecutionContext;

  function fetchApi(
    path: string,
    opts: {
      method?: string;
      bearer?: string;
      cookie?: string;
      headers?: Record<string, string>;
      body?: unknown;
    } = {},
  ) {
    const headers = new Headers(opts.headers);
    if (opts.bearer) headers.set("authorization", "Bearer " + opts.bearer);
    if (opts.cookie) headers.set("cookie", opts.cookie);
    if (opts.body !== undefined)
      headers.set("content-type", "application/json");
    headers.set("origin", ORIGIN);
    return worker.fetch(
      new Request(ORIGIN + path, {
        method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
        redirect: "manual",
        headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      }),
      env,
      ctx,
    );
  }

  return {
    fetchApi,
    inbox,
    close() {
      rooms.forEach((db) => db.close());
    },
  };
}

/** Minimal recursive OpenAPI 3.1 schema checker for contract assertions. */
function assertMatchesSchema(
  doc: any,
  schema: any,
  value: unknown,
  path = "$",
): void {
  if (!schema) return;
  if (schema.$ref) {
    const name = schema.$ref.replace("#/components/schemas/", "");
    const target = doc.components?.schemas?.[name];
    assert.ok(target, `Unresolved $ref ${schema.$ref} at ${path}`);
    return assertMatchesSchema(doc, target, value, path);
  }
  if (schema.allOf) {
    for (const part of schema.allOf)
      assertMatchesSchema(doc, part, value, path);
    return;
  }
  if (schema.oneOf) {
    const errs: string[] = [];
    for (const branch of schema.oneOf) {
      try {
        assertMatchesSchema(doc, branch, value, path);
        return;
      } catch (e) {
        errs.push((e as Error).message);
      }
    }
    assert.fail(`Value at ${path} matched none of oneOf: ${errs.join(" | ")}`);
  }
  if (schema.const !== undefined) {
    assert.deepEqual(
      value,
      schema.const,
      `${path} expected const ${schema.const}`,
    );
  }
  if (schema.enum) {
    assert.ok(
      schema.enum.includes(value),
      `${path} value ${JSON.stringify(value)} not in enum ${JSON.stringify(schema.enum)}`,
    );
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    const ok = types.some((t: string) => {
      if (t === "null") return value === null;
      if (t === "array") return Array.isArray(value);
      if (t === "integer")
        return typeof value === "number" && Number.isInteger(value);
      if (t === "number")
        return typeof value === "number" && Number.isFinite(value);
      if (t === "object")
        return (
          typeof value === "object" && value !== null && !Array.isArray(value)
        );
      return typeof value === t;
    });
    assert.ok(
      ok,
      `${path} expected type ${JSON.stringify(types)}, got ${JSON.stringify(value)}`,
    );
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (schema.required) {
      for (const req of schema.required) {
        assert.ok(req in obj, `${path} missing required property "${req}"`);
      }
    }
    if (schema.properties) {
      for (const [k, v] of Object.entries(obj)) {
        if (k in schema.properties) {
          assertMatchesSchema(doc, schema.properties[k], v, `${path}.${k}`);
        } else if (schema.additionalProperties === false) {
          assert.fail(`${path} has unexpected property "${k}"`);
        }
      }
    }
  }
  if (Array.isArray(value) && schema.items) {
    for (let i = 0; i < Math.min(value.length, 10); i++) {
      assertMatchesSchema(doc, schema.items, value[i], `${path}[${i}]`);
    }
  }
}

/** Verify declared OpenAPI response headers against an actual HTTP Response. */
function assertMatchesHeaders(
  doc: any,
  responseSpec: any,
  res: Response,
  label: string,
): void {
  const declared = responseSpec?.headers;
  if (!declared) return;
  for (const [name, rawDef] of Object.entries<any>(declared)) {
    const def = rawDef.$ref
      ? doc.components?.headers?.[
          rawDef.$ref.replace("#/components/headers/", "")
        ]
      : rawDef;
    assert.ok(def, `Unresolved header ${name} on ${label}`);
    const actual = res.headers.get(name);
    if (def.required) {
      assert.ok(actual !== null, `${label} missing required header "${name}"`);
    }
    if (actual !== null && def.schema) {
      assertMatchesSchema(doc, def.schema, actual, `${label}.headers[${name}]`);
    }
  }
}

test("GET /api/health returns ok:true, version/release metadata, and discovery links matching OpenAPI", async (t) => {
  const { fetchApi, close } = harness();
  t.after(close);

  const specRes = await fetchApi("/openapi.json");
  assert.equal(specRes.status, 200);
  const spec = (await specRes.json()) as any;

  const res = await fetchApi("/api/health");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const health = (await res.json()) as any;
  assert.equal(health.ok, true);
  assert.equal(health.service, "moku");
  assert.equal(health.version, pkg.version);
  assert.equal(health.release, "test-sha-0170");
  assert.equal(health.sha, "test-sha-0170");
  assert.equal(health.openapi, "/openapi.json");
  assert.equal(health.llms, "/llms.txt");
  assertMatchesSchema(
    spec,
    spec.paths["/api/health"].get.responses["200"].content["application/json"]
      .schema,
    health,
    "$.health",
  );

  const head = await fetchApi("/api/health", { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
  assert.equal((await fetchApi("/api/health", { method: "POST" })).status, 405);
});

test("GET /openapi.json is strict OpenAPI 3.1.0 with explicit security on every operation and matches /llms.txt verbatim", async (t) => {
  const { fetchApi, close } = harness();
  t.after(close);

  const specRes = await fetchApi("/openapi.json");
  assert.equal(specRes.status, 200);
  assert.match(
    specRes.headers.get("content-type") ?? "",
    /^application\/json/i,
  );
  const spec = (await specRes.json()) as any;

  assert.equal(spec.openapi, "3.1.0");
  assert.equal(spec.info.version, pkg.version);
  assert.equal(spec.servers[0].url, ORIGIN);

  // Check zero OpenAPI 3.0 `nullable` keywords and all $refs resolve.
  const walk = (node: unknown, loc: string) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach((item, i) => walk(item, `${loc}[${i}]`));
      return;
    }
    const obj = node as Record<string, unknown>;
    assert.ok(!("nullable" in obj), `OpenAPI 3.0 "nullable" found at ${loc}`);
    if (typeof obj.$ref === "string") {
      const match = obj.$ref.match(/^#\/components\/([^/]+)\/([^/]+)$/);
      assert.ok(match, `Unsupported $ref ${obj.$ref} at ${loc}`);
      assert.ok(
        spec.components?.[match[1]]?.[match[2]],
        `Broken $ref ${obj.$ref} at ${loc}`,
      );
    }
    for (const [k, v] of Object.entries(obj)) walk(v, `${loc}.${k}`);
  };
  walk(spec, "$");

  // Unique normalized paths, unique operationIds, explicit security & path params on every operation.
  const normalizedPaths = new Set<string>();
  const opIds = new Set<string>();
  const methods = ["get", "post", "put", "patch", "delete", "head", "options"];
  const schemeNames = new Set(Object.keys(spec.components.securitySchemes));

  for (const [pathTemplate, pathItem] of Object.entries<any>(spec.paths)) {
    const normalized = pathTemplate.replace(/\{[^}]+\}/g, "{}");
    assert.ok(
      !normalizedPaths.has(normalized),
      `Duplicate normalized path template: ${pathTemplate}`,
    );
    normalizedPaths.add(normalized);

    const templateParams = [...pathTemplate.matchAll(/\{([^}]+)\}/g)].map(
      (m) => m[1],
    );
    const sharedParams = (pathItem.parameters ?? []).filter(
      (p: any) => p.in === "path",
    );

    for (const m of methods) {
      const op = pathItem[m];
      if (!op) continue;
      assert.ok(
        op.operationId,
        `Missing operationId on ${m.toUpperCase()} ${pathTemplate}`,
      );
      assert.ok(
        !opIds.has(op.operationId),
        `Duplicate operationId ${op.operationId}`,
      );
      opIds.add(op.operationId);
      assert.ok(
        Array.isArray(op.security),
        `Missing explicit security array on ${m.toUpperCase()} ${pathTemplate}`,
      );
      for (const reqObj of op.security) {
        for (const scheme of Object.keys(reqObj)) {
          assert.ok(
            schemeNames.has(scheme),
            `Unknown security scheme "${scheme}" on ${m.toUpperCase()} ${pathTemplate}`,
          );
        }
      }
      const declaredPathParams = new Set(
        [
          ...sharedParams,
          ...(op.parameters ?? []).filter((p: any) => p.in === "path"),
        ].map((p: any) => p.name),
      );
      for (const paramName of templateParams) {
        assert.ok(
          declaredPathParams.has(paramName),
          `Path parameter {${paramName}} undeclared on ${m.toUpperCase()} ${pathTemplate}`,
        );
      }
    }
  }

  // Verify /llms.txt exists, is text/plain; charset=utf-8, and every endpoint it cites exists in /openapi.json.
  const llmsRes = await fetchApi("/llms.txt");
  assert.equal(llmsRes.status, 200);
  assert.equal(
    llmsRes.headers.get("content-type"),
    "text/plain; charset=utf-8",
  );
  const llms = await llmsRes.text();
  assert.match(llms, new RegExp(`v${pkg.version.replace(/\./g, "\\.")}`));
  assert.match(llms, /\/api\/health/);
  assert.match(llms, /\/openapi\.json/);
  assert.match(llms, /\/api\/games\/\$CODE\/legal/);
  assert.match(llms, /\/api\/games\/\$CODE\/score/);
  assert.match(llms, /\/api\/puzzles\/learn-liberty\/attempt/);

  const specPaths = Object.keys(spec.paths);
  const matchesTemplate = (concrete: string) =>
    specPaths.some((tpl) => {
      const rx = new RegExp(
        "^" + tpl.replace(/\{[^}]+\}/g, "[^/]+").replace(/\./g, "\\.") + "$",
      );
      return rx.test(concrete);
    });

  // Extract every backticked or URL-referenced /api/... path from llms.txt (excluding wildcards like /api/games*).
  const cited = [
    ...llms.matchAll(
      /(?:https:\/\/moku\.test)?(\/api\/[A-Za-z0-9_${}*-]+(?:\/[A-Za-z0-9_${}*-]+)*)/g,
    ),
  ].map((m) => m[1]);
  assert.ok(cited.length >= 10, "Expected llms.txt to cite API endpoints");
  for (const raw of cited) {
    if (raw.includes("*")) continue;
    const concrete = raw.replace(/\$CODE/g, "ABCDEF23");
    assert.ok(
      matchesTemplate(concrete),
      `Path cited in /llms.txt (${raw}) is missing from /openapi.json`,
    );
  }
});

test("deterministic agent-playable Go game loop: create, join, legal moves, capture, pass, score, dead stones & resign", async (t) => {
  const { fetchApi, close } = harness();
  t.after(close);

  const spec = (await (await fetchApi("/openapi.json")).json()) as any;

  // 1. Unauthenticated creation returns 401.
  assert.equal(
    (await fetchApi("/api/games", { body: { mode: "live", size: 9 } })).status,
    401,
  );

  // 2. Black creates a 9x9 live match.
  const createdRes = await fetchApi("/api/games", {
    bearer: SEAT_BLACK,
    body: { mode: "live", size: 9, color: 1 },
  });
  assert.equal(createdRes.status, 200);
  const created = (await createdRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/games"].post.responses["200"].content["application/json"]
      .schema,
    created,
    "$.created",
  );
  const code = created.id as string;
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);

  // 3. Before White joins, /legal reports joined=false and empty legalMoves.
  const preLegalRes = await fetchApi(`/api/games/${code}/legal`, {
    bearer: SEAT_BLACK,
  });
  assert.equal(preLegalRes.status, 200);
  const preLegal = (await preLegalRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/games/{code}/legal"].get.responses["200"].content[
      "application/json"
    ].schema,
    preLegal,
    "$.preLegal",
  );
  assert.equal(preLegal.joined, false);
  assert.equal(preLegal.yourTurn, false);
  assert.deepEqual(preLegal.legalMoves, []);

  // 4. White joins the match.
  const joinRes = await fetchApi(`/api/games/${code}/join`, {
    bearer: SEAT_WHITE,
    body: {},
  });
  assert.equal(joinRes.status, 200);
  const joined = (await joinRes.json()) as any;
  assert.equal(joined.online.joined, true);
  assert.equal(joined.online.me, 2);

  // 5. Outsider is blocked with 403 on read, legal, score, and move.
  for (const [method, suffix, body] of [
    ["GET", "", undefined],
    ["GET", "/legal", undefined],
    ["GET", "/score", undefined],
    ["POST", "/move", { move: "E5", ply: 0 }],
  ] as const) {
    assert.equal(
      (
        await fetchApi(`/api/games/${code}${suffix}`, {
          method,
          bearer: SEAT_OUTSIDER,
          body,
        })
      ).status,
      403,
    );
  }

  // 6. Inspect legal moves as Black: all 81 intersections + pass = 82 legal moves.
  const openLegal = (await (
    await fetchApi(`/api/games/${code}/legal`, { bearer: SEAT_BLACK })
  ).json()) as any;
  assert.equal(openLegal.joined, true);
  assert.equal(openLegal.yourTurn, true);
  assert.equal(openLegal.legalMoves.length, 82);
  assert.ok(openLegal.legalVertices.includes("E5"));
  assert.ok(openLegal.legalVertices.includes("pass"));

  // 7. Play a capture sequence mixing Go vertex strings and integer board indices.
  const seq: [string, string | number, number][] = [
    [SEAT_BLACK, "E6", 0], // idx 31
    [SEAT_WHITE, "E5", 1], // idx 40
    [SEAT_BLACK, "D5", 2], // idx 39
    [SEAT_WHITE, "A9", 3], // idx 0
    [SEAT_BLACK, 41, 4], // F5 by integer index
    [SEAT_WHITE, "B9", 5], // idx 1
    [SEAT_BLACK, "E4", 6], // idx 49 -> captures White E5!
  ];
  let latest: any;
  for (const [seat, move, ply] of seq) {
    const r = await fetchApi(`/api/games/${code}/move`, {
      bearer: seat,
      body: { move, ply },
    });
    assert.equal(r.status, 200, `Move ${move} at ply ${ply} failed`);
    latest = (await r.json()) as any;
  }
  assert.deepEqual(latest.pos.captures, [1, 0]);
  assert.equal(
    latest.pos.board[40],
    0,
    "Captured stone at E5 should be removed",
  );

  // Wrong turn -> 409, stale ply -> 409, occupied point -> 400, invalid coord -> 400.
  assert.equal(
    (
      await fetchApi(`/api/games/${code}/move`, {
        bearer: SEAT_BLACK,
        body: { move: "C3", ply: 7 },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await fetchApi(`/api/games/${code}/move`, {
        bearer: SEAT_WHITE,
        body: { move: "C3", ply: 5 },
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await fetchApi(`/api/games/${code}/move`, {
        bearer: SEAT_WHITE,
        body: { move: "E6", ply: 7 },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await fetchApi(`/api/games/${code}/move`, {
        bearer: SEAT_WHITE,
        body: { move: "Z99", ply: 7 },
      })
    ).status,
    400,
  );

  // 8. End by two consecutive passes ("pass" then -1).
  assert.equal(
    (
      await fetchApi(`/api/games/${code}/move`, {
        bearer: SEAT_WHITE,
        body: { move: "pass", ply: 7 },
      })
    ).status,
    200,
  );
  const ended = (await (
    await fetchApi(`/api/games/${code}/move`, {
      bearer: SEAT_BLACK,
      body: { move: -1, ply: 8 },
    })
  ).json()) as any;
  assert.equal(ended.pos.passes, 2);
  assert.equal(ended.online.deadline, null);

  // 9. Legal moves are empty once ended.
  const endedLegal = (await (
    await fetchApi(`/api/games/${code}/legal`, { bearer: SEAT_BLACK })
  ).json()) as any;
  assert.equal(endedLegal.finished, true);
  assert.deepEqual(endedLegal.legalMoves, []);

  // 10. Deterministic area score via GET /score and dead-stone removal via POST /score.
  const scoreRes = await fetchApi(`/api/games/${code}/score`, {
    bearer: SEAT_BLACK,
  });
  assert.equal(scoreRes.status, 200);
  const scored = (await scoreRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/games/{code}/score"].get.responses["200"].content[
      "application/json"
    ].schema,
    scored,
    "$.scored",
  );
  assert.equal(scored.finished, true);
  assert.equal(scored.status, "finished");
  assert.equal(scored.by, "points");
  assert.equal(scored.black, 5); // 4 stones (E6, D5, F5, E4) + 1 surrounded empty (E5)
  assert.equal(scored.white, 8.5); // 2 stones (A9, B9) + 6.5 komi
  assert.equal(scored.winner, "White");
  assert.equal(scored.margin, 3.5);
  assert.equal(scored.result, "White wins by 3½");

  // Removing dead White stones at A9 and B9 gives Black the entire board (81 vs 6.5).
  const deadRes = await fetchApi(`/api/games/${code}/score`, {
    method: "POST",
    bearer: SEAT_BLACK,
    body: { dead: ["A9", "B9"] },
  });
  assert.equal(deadRes.status, 200);
  const deadScored = (await deadRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/games/{code}/score"].post.responses["200"].content[
      "application/json"
    ].schema,
    deadScored,
    "$.deadScored",
  );
  assert.deepEqual(deadScored.dead, [0, 1]);
  assert.deepEqual(deadScored.deadVertices, ["A9", "B9"]);
  assert.equal(deadScored.black, 81);
  assert.equal(deadScored.white, 6.5);
  assert.equal(deadScored.winner, "Black");

  // Marking an empty intersection as dead fails with 400.
  assert.equal(
    (
      await fetchApi(`/api/games/${code}/score`, {
        method: "POST",
        bearer: SEAT_BLACK,
        body: { dead: ["E5"] },
      })
    ).status,
    400,
  );

  // 11. Resignation workflow.
  const g2 = (await (
    await fetchApi("/api/games", {
      bearer: SEAT_BLACK,
      body: { mode: "correspondence", size: 9 },
    })
  ).json()) as any;
  assert.equal(
    (
      await fetchApi(`/api/games/${g2.id}/move`, {
        bearer: SEAT_BLACK,
        body: { move: "resign", ply: 0 },
      })
    ).status,
    200,
  );
  const resignScore = (await (
    await fetchApi(`/api/games/${g2.id}/score`, { bearer: SEAT_BLACK })
  ).json()) as any;
  assert.equal(resignScore.finished, true);
  assert.equal(resignScore.winner, "White");
  assert.equal(resignScore.by, "resignation");
  assert.equal(resignScore.margin, null);
  assert.equal(resignScore.result, "White wins · resignation");
});

test("deterministic spoiler-free puzzle API: list, inspect, hint, trap, wrong, illegal, and solve", async (t) => {
  const { fetchApi, close } = harness();
  t.after(close);

  const spec = (await (await fetchApi("/openapi.json")).json()) as any;

  // 1. List Learn exercises (public, no auth, spoiler-free).
  const listRes = await fetchApi("/api/puzzles?tier=learn&limit=5");
  assert.equal(listRes.status, 200);
  const list = (await listRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/puzzles"].get.responses["200"].content["application/json"]
      .schema,
    list,
    "$.puzzleList",
  );
  assert.equal(list.total, 5);
  assert.equal(list.puzzles.length, 5);
  for (const p of list.puzzles) {
    assert.ok(!("targets" in p), "Puzzle list must not leak targets");
    assert.ok(
      !("solution_move" in p),
      "Puzzle list must not leak solution_move",
    );
  }

  // 2. Inspect a puzzle detail (spoiler-free).
  const detailRes = await fetchApi("/api/puzzles/learn-liberty");
  assert.equal(detailRes.status, 200);
  const detail = (await detailRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/puzzles/{id}"].get.responses["200"].content[
      "application/json"
    ].schema,
    detail,
    "$.puzzleDetail",
  );
  assert.ok(!("targets" in detail));
  assert.ok(detail.legalVertices.includes("E4"));

  // 3. Hint without reveal does not spoil answer; ?reveal=true reveals E4.
  const hint = (await (
    await fetchApi("/api/puzzles/learn-liberty/hint")
  ).json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/puzzles/{id}/hint"].get.responses["200"].content[
      "application/json"
    ].schema,
    hint,
    "$.puzzleHint",
  );
  assert.equal(hint.answer, null);
  assert.equal(hint.answerIndex, null);

  const revealed = (await (
    await fetchApi("/api/puzzles/learn-liberty/hint?reveal=true")
  ).json()) as any;
  assert.equal(revealed.answer, "E4");
  assert.equal(revealed.answerIndex, 49);

  // 4. Illegal, wrong, and solved attempts on learn-liberty.
  const occupied = (await (
    await fetchApi("/api/puzzles/learn-liberty/attempt", {
      body: { move: "E5" },
    })
  ).json()) as any;
  assert.equal(occupied.outcome, "illegal");
  assert.equal(occupied.solved, false);
  assert.equal(occupied.refusal, "occupied");

  const wrong = (await (
    await fetchApi("/api/puzzles/learn-liberty/attempt", {
      body: { move: "A1" },
    })
  ).json()) as any;
  assert.equal(wrong.outcome, "wrong");
  assert.equal(wrong.solved, false);
  assert.equal(wrong.solutionLine, undefined);

  const solved = (await (
    await fetchApi("/api/puzzles/learn-liberty/attempt", {
      body: { move: "E4" },
    })
  ).json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/puzzles/{id}/attempt"].post.responses["200"].content[
      "application/json"
    ].schema,
    solved,
    "$.puzzleSolved",
  );
  assert.equal(solved.outcome, "solved");
  assert.equal(solved.solved, true);
  assert.deepEqual(solved.solutionLine, ["E4"]);

  // 5. Verified KataGo puzzle trap & solve check.
  const sample = beginnerFile.puzzles.find((p) => p.traps.length > 0)!;
  const trapRes = await fetchApi(`/api/puzzles/${sample.id}/attempt`, {
    body: { move: sample.traps[0].move },
  });
  assert.equal(trapRes.status, 200);
  const trap = (await trapRes.json()) as any;
  assert.equal(trap.outcome, "trap");
  assert.equal(trap.solved, false);
  assert.ok(Array.isArray(trap.refutation) && trap.refutation.length >= 2);
  assert.equal(trap.solutionLine, undefined);

  const solvedVerified = (await (
    await fetchApi(`/api/puzzles/${sample.id}/attempt`, {
      body: { move: sample.solution_move },
    })
  ).json()) as any;
  assert.equal(solvedVerified.outcome, "solved");
  assert.equal(solvedVerified.solved, true);
  assert.ok(
    Array.isArray(solvedVerified.solutionLine) &&
      solvedVerified.solutionLine.length >= 1,
  );

  // Unknown puzzle -> 404; invalid size filter -> 400.
  assert.equal((await fetchApi("/api/puzzles/does-not-exist")).status, 404);
  assert.equal((await fetchApi("/api/puzzles?size=7")).status, 400);
});

test("account, personal API v1, and coach usage responses match OpenAPI schemas and enforce headers", async (t) => {
  const { fetchApi, inbox, close } = harness();
  t.after(close);

  const spec = (await (await fetchApi("/openapi.json")).json()) as any;

  // Coach usage GET 200 / POST 405
  const usageRes = await fetchApi("/api/coach/usage");
  assert.equal(usageRes.status, 200);
  assertMatchesSchema(
    spec,
    spec.paths["/api/coach/usage"].get.responses["200"].content[
      "application/json"
    ].schema,
    (await usageRes.json()) as any,
    "$.usage",
  );
  assert.equal(
    (await fetchApi("/api/coach/usage", { method: "POST" })).status,
    405,
  );

  // Guest /api/me matches MeResponse
  const guestMe = (await (
    await fetchApi("/api/me", { bearer: SEAT_BLACK })
  ).json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/me"].get.responses["200"].content["application/json"]
      .schema,
    guestMe,
    "$.guestMe",
  );

  // Sign in via magic link
  assert.equal(
    (
      await fetchApi("/api/auth/sign-in/magic-link", {
        body: { email: "agent@example.com", callbackURL: "/" },
      })
    ).status,
    200,
  );
  const link = inbox.at(-1)!.text.match(/https:\/\/\S+/)![0];
  const verify = await fetchApi(link.slice(ORIGIN.length));
  const cookie = verify.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");

  const authedMe = (await (
    await fetchApi("/api/me", { bearer: SEAT_BLACK, cookie })
  ).json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/me"].get.responses["200"].content["application/json"]
      .schema,
    authedMe,
    "$.authedMe",
  );
  assert.equal(authedMe.user.email, "agent@example.com");

  // PUT /api/me/puzzles requires x-moku-account header (400 without it, 200 with it).
  assert.equal(
    (
      await fetchApi("/api/me/puzzles", {
        method: "PUT",
        bearer: SEAT_BLACK,
        cookie,
        body: { results: [{ id: "learn-liberty", solved: true }] },
      })
    ).status,
    400,
  );
  const syncedPuzzles = await fetchApi("/api/me/puzzles", {
    method: "PUT",
    bearer: SEAT_BLACK,
    cookie,
    headers: { "x-moku-account": authedMe.user.id },
    body: { results: [{ id: "learn-liberty", solved: true }] },
  });
  assert.equal(syncedPuzzles.status, 200);
  assertMatchesSchema(
    spec,
    spec.paths["/api/me/puzzles"].put.responses["200"].content[
      "application/json"
    ].schema,
    (await syncedPuzzles.json()) as any,
    "$.syncedPuzzles",
  );

  // Save both a finished game (with KataGo key moment) and an unfinished game,
  // plus placement checkpoint, then verify /api/me/* and /api/v1/* schemas & headers.
  const finishedMoves = [
    40, 20, 30, 50, 22, 60, 41, 31, 49, 39, 12, 68, 24, 56, 33, 47, 14, 66, 26,
    54,
  ];
  const saveGamesRes = await fetchApi("/api/me/games", {
    method: "PUT",
    bearer: SEAT_BLACK,
    cookie,
    headers: { "x-moku-account": authedMe.user.id },
    body: {
      games: [
        {
          id: "g-finished",
          mode: "solo",
          side: 1,
          pos: { size: 9, moves: finishedMoves },
          started: 1_700_000_000_000,
          updated: 1_700_000_060_000,
          resigned: 2,
          moments: [{ ply: 2, best: 49, loss: 3.3, drop: 0.08 }],
        },
        {
          id: "g-unfinished",
          mode: "solo",
          side: 1,
          pos: { size: 9, moves: [40, 20, 30] },
          started: 1_700_000_100_000,
          updated: 1_700_000_120_000,
        },
      ],
    },
  });
  assert.equal(saveGamesRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/me/games"].put.responses["200"],
    saveGamesRes,
    "PUT /api/me/games",
  );
  assertMatchesSchema(
    spec,
    spec.paths["/api/me/games"].put.responses["200"].content["application/json"]
      .schema,
    (await saveGamesRes.json()) as any,
    "$.saveGames",
  );

  const placementRes = await fetchApi("/api/me/placement", {
    method: "PUT",
    bearer: SEAT_BLACK,
    cookie,
    headers: { "x-moku-account": authedMe.user.id },
    body: { grade: 18, updated: 1_700_000_000_000 },
  });
  assert.equal(placementRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/me/placement"].put.responses["200"],
    placementRes,
    "PUT /api/me/placement",
  );
  assertMatchesSchema(
    spec,
    spec.paths["/api/me/placement"].put.responses["200"].content[
      "application/json"
    ].schema,
    (await placementRes.json()) as any,
    "$.placement",
  );

  const habitsRes = await fetchApi("/api/me/habits", {
    bearer: SEAT_BLACK,
    cookie,
  });
  assert.equal(habitsRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/me/habits"].get.responses["200"],
    habitsRes,
    "GET /api/me/habits",
  );
  assertMatchesSchema(
    spec,
    spec.paths["/api/me/habits"].get.responses["200"].content[
      "application/json"
    ].schema,
    (await habitsRes.json()) as any,
    "$.habits",
  );

  // Create personal API keys (full and games-only) and verify ApiKeyCreated + GET /api/me/keys.
  const fullKeyRes = await fetchApi("/api/me/keys", {
    bearer: SEAT_BLACK,
    cookie,
    body: {
      name: "Full Contract Key",
      scopes: ["profile", "games", "analysis"],
    },
  });
  assert.equal(fullKeyRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/me/keys"].post.responses["200"],
    fullKeyRes,
    "POST /api/me/keys",
  );
  const fullKey = (await fullKeyRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/me/keys"].post.responses["200"].content["application/json"]
      .schema,
    fullKey,
    "$.fullKey",
  );

  const gamesOnlyKeyRes = await fetchApi("/api/me/keys", {
    bearer: SEAT_BLACK,
    cookie,
    body: { name: "Games Only Key", scopes: ["games"] },
  });
  assert.equal(gamesOnlyKeyRes.status, 200);
  const gamesOnlyKey = (await gamesOnlyKeyRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/me/keys"].post.responses["200"].content["application/json"]
      .schema,
    gamesOnlyKey,
    "$.gamesOnlyKey",
  );

  const listKeysRes = await fetchApi("/api/me/keys", {
    bearer: SEAT_BLACK,
    cookie,
  });
  assert.equal(listKeysRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/me/keys"].get.responses["200"],
    listKeysRes,
    "GET /api/me/keys",
  );
  assertMatchesSchema(
    spec,
    spec.paths["/api/me/keys"].get.responses["200"].content["application/json"]
      .schema,
    (await listKeysRes.json()) as any,
    "$.listKeys",
  );

  const v1IndexRes = await fetchApi("/api/v1");
  assert.equal(v1IndexRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/v1"].get.responses["200"],
    v1IndexRes,
    "GET /api/v1",
  );
  assertMatchesSchema(
    spec,
    spec.paths["/api/v1"].get.responses["200"].content["application/json"]
      .schema,
    (await v1IndexRes.json()) as any,
    "$.v1Index",
  );

  const v1MeRes = await fetchApi("/api/v1/me", { bearer: fullKey.key });
  assert.equal(v1MeRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/v1/me"].get.responses["200"],
    v1MeRes,
    "GET /api/v1/me",
  );
  const v1Me = (await v1MeRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/v1/me"].get.responses["200"].content["application/json"]
      .schema,
    v1Me,
    "$.v1Me",
  );
  assert.equal(v1Me.games.finished, 1);
  assert.equal(v1Me.games.in_progress, 1);

  // GET /api/v1/games with both finished and unfinished games.
  const v1GamesRes = await fetchApi("/api/v1/games", { bearer: fullKey.key });
  assert.equal(v1GamesRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/v1/games"].get.responses["200"],
    v1GamesRes,
    "GET /api/v1/games",
  );
  const v1Games = (await v1GamesRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/v1/games"].get.responses["200"].content["application/json"]
      .schema,
    v1Games,
    "$.v1Games",
  );
  assert.equal(v1Games.total, 2);
  const listedUnfinished = v1Games.games.find(
    (g: any) => g.id === "g-unfinished",
  );
  const listedFinished = v1Games.games.find((g: any) => g.id === "g-finished");
  assert.equal(listedUnfinished.status, "in progress");
  assert.equal(listedUnfinished.result, null);
  assert.equal(listedUnfinished.url, `${ORIGIN}/api/v1/games/g-unfinished`);
  assert.equal(listedFinished.status, "finished");
  assert.equal(listedFinished.url, `${ORIGIN}/api/v1/games/g-finished`);

  // GET /api/v1/games/{id} for BOTH finished and unfinished games (with & without analysis scope).
  const v1FinishedRes = await fetchApi("/api/v1/games/g-finished", {
    bearer: fullKey.key,
  });
  assert.equal(v1FinishedRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/v1/games/{id}"].get.responses["200"],
    v1FinishedRes,
    "GET /api/v1/games/g-finished",
  );
  const v1Finished = (await v1FinishedRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/v1/games/{id}"].get.responses["200"].content[
      "application/json"
    ].schema,
    v1Finished,
    "$.v1Finished",
  );
  assert.equal(v1Finished.url, `${ORIGIN}/api/v1/games/g-finished`);
  assert.equal(v1Finished.status, "finished");
  assert.equal(v1Finished.analysis.key_moments.length, 1);

  const v1UnfinishedRes = await fetchApi("/api/v1/games/g-unfinished", {
    bearer: fullKey.key,
  });
  assert.equal(v1UnfinishedRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/v1/games/{id}"].get.responses["200"],
    v1UnfinishedRes,
    "GET /api/v1/games/g-unfinished",
  );
  const v1Unfinished = (await v1UnfinishedRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/v1/games/{id}"].get.responses["200"].content[
      "application/json"
    ].schema,
    v1Unfinished,
    "$.v1Unfinished",
  );
  assert.equal(v1Unfinished.url, `${ORIGIN}/api/v1/games/g-unfinished`);
  assert.equal(v1Unfinished.status, "in progress");
  assert.equal(v1Unfinished.result, null);

  const v1NoAnalysisRes = await fetchApi("/api/v1/games/g-finished", {
    bearer: gamesOnlyKey.key,
  });
  assert.equal(v1NoAnalysisRes.status, 200);
  const v1NoAnalysis = (await v1NoAnalysisRes.json()) as any;
  assertMatchesSchema(
    spec,
    spec.paths["/api/v1/games/{id}"].get.responses["200"].content[
      "application/json"
    ].schema,
    v1NoAnalysis,
    "$.v1NoAnalysis",
  );
  assert.equal(typeof v1NoAnalysis.analysis, "string");
  assert.equal(v1NoAnalysis.url, `${ORIGIN}/api/v1/games/g-finished`);

  // Verify v1 error responses (401, 403, 404, 405) match V1ErrorResponse & headers.
  for (const [label, res, code] of [
    ["401", await fetchApi("/api/v1/games"), "401"],
    ["403", await fetchApi("/api/v1/me", { bearer: gamesOnlyKey.key }), "403"],
    [
      "404",
      await fetchApi("/api/v1/games/missing-id", { bearer: fullKey.key }),
      "404",
    ],
    [
      "405",
      await fetchApi("/api/v1/games", { method: "POST", bearer: fullKey.key }),
      "405",
    ],
  ] as const) {
    assert.equal(res.status, Number(code));
    assertMatchesHeaders(
      spec,
      spec.paths["/api/v1/games/{id}"].get.responses[code],
      res,
      `v1 ${label}`,
    );
    assertMatchesSchema(
      spec,
      spec.paths["/api/v1/games/{id}"].get.responses[code].content[
        "application/json"
      ].schema,
      (await res.json()) as any,
      `$.v1Error_${label}`,
    );
  }

  // Revoke a key and check DELETE /api/me/keys/{id} schema & headers.
  const revokeRes = await fetchApi(`/api/me/keys/${gamesOnlyKey.id}`, {
    method: "DELETE",
    bearer: SEAT_BLACK,
    cookie,
  });
  assert.equal(revokeRes.status, 200);
  assertMatchesHeaders(
    spec,
    spec.paths["/api/me/keys/{id}"].delete.responses["200"],
    revokeRes,
    "DELETE /api/me/keys/{id}",
  );
  assertMatchesSchema(
    spec,
    spec.paths["/api/me/keys/{id}"].delete.responses["200"].content[
      "application/json"
    ].schema,
    (await revokeRes.json()) as any,
    "$.revokeKey",
  );
});

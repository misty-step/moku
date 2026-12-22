import test from "node:test";
import assert from "node:assert/strict";
import { coach, historyTools, levelOf, type Ask } from "../src/coach";
import { grounded, plies, wrongSides } from "../src/grounding";
import { ledger, sgf, unpack } from "../src/record";
import type { Game, Stored } from "../src/types";

// What the reading tool might return for one position.
const reading = {
  black_stones: "E5 D4",
  white_stones: "C7 F6",
  with_best_play: { winrate_percent: 62, lead_points: 3.4 },
  played: {
    move: "G3",
    winrate_percent: 41,
    lead_points: -1.2,
    points_lost: 4.6,
    winrate_lost_percent: 21,
  },
  candidates: [
    { order: 1, move: "E7", lead_points: 3.4, expected_line: "E7 F7 E6" },
    { order: 2, move: "C4", lead_points: 2.1, expected_line: "C4 C5" },
  ],
};

test("the grounding check passes a faithful reply and catches each kind of invention", () => {
  // Control: every point and figure is in the reading, however it is rounded.
  for (const faithful of [
    "E7 was the point: after E7 F7 E6 you lead by 3.4 points instead of trailing.",
    "G3 cost about 5 points and 21% of your winning chances. E7 presses C7.",
    "G3 lost 4.6 points; C4 would still have kept a two-point lead.",
    "Your stones at E5 and D4 needed E7 first. G3 drops you to 41 percent.",
    "E7.",
  ])
    assert.deepEqual(grounded(faithful, [reading]), {
      ok: true,
      moves: [],
      numbers: [],
    });
  // Planted defects: a point the engine never read, a point off this board's
  // stones and lines, a score and a win chance that are not the engine's.
  assert.deepEqual(grounded("H8 was bigger than G3.", [reading]).moves, ["H8"]);
  assert.deepEqual(
    grounded("After E7 F7 E6 D7 you are safe.", [reading]).moves,
    ["D7"],
  );
  assert.deepEqual(grounded("G3 gave away 12 points.", [reading]).numbers, [
    "12 points",
  ]);
  assert.deepEqual(grounded("G3 lost seven points.", [reading]).numbers, [
    "seven points",
  ]);
  assert.deepEqual(grounded("You fell to 15% after G3.", [reading]).numbers, [
    "15%",
  ]);
  assert.equal(grounded("E7 keeps a 9-point lead.", [reading]).ok, false);
  // A win chance may be counted in "points"; a score may not borrow from it.
  const swing = [
    { points_lost: 1.1, winrate_lost_percent: 24, moves: "G4 G5" },
  ];
  assert.equal(
    grounded("G4 let White take G5, dropping your winrate by 24 points.", swing)
      .ok,
    true,
  );
  assert.equal(
    grounded("G4 cost about a point. Your win chance fell 24 points.", swing)
      .ok,
    true,
  );
  assert.deepEqual(grounded("G4 cost 24 points.", swing).numbers, [
    "24 points",
  ]);
  assert.deepEqual(
    grounded("Your win chance held. G4 cost 24 points.", swing).numbers,
    ["24 points"],
  );
  assert.deepEqual(
    grounded("G4 dropped your winrate by 30 points.", swing).numbers,
    ["30 points"],
  );
  assert.equal(
    grounded("G4 cut your winning chances by 24 percentage points.", swing).ok,
    true,
  );
  assert.deepEqual(
    grounded("G4 cut your winning chances by 30 percentage points.", swing)
      .numbers,
    ["30 percentage points"],
  );
  // With no tool results there is nothing to stand on.
  assert.equal(grounded("E7 is better.", []).ok, false);
});

test("no move of the opponent's is ever offered to the player", () => {
  // Black to play: Black E7, White F7, Black E6, White D3. Second choice C4.
  const lines = [
    plies("Black E7, White F7, Black E6, White D3", "Black", "Black"),
    plies("C4 C5", "Black", "Black", true),
  ];
  const stones = new Set(["E5", "D4", "C7", "F6"]);
  const wrong = (reply: string) => wrongSides(reply, lines, stones, true);
  for (const faithful of [
    "Play E7 to press the stone at C7.",
    "Try E7. If White answers F7, extend to E6.",
    "E7 connects to E5; after White's reply at F7, you can play E6.",
    "Play E7 before White takes it, then follow up at E6.",
    "After E7 F7 E6 your stones at E5 and D4 are safe.",
    "E7 is bigger than C4.",
    "F7 is White's best reply, and E6 keeps you connected.",
    "Black E7, White F7, Black E6: your group lives.",
    "When they block at F7, you gain E6.",
    "E7 stops White from cutting at F7.",
    "White is predicted to answer Black's E7 with F7.",
    "After your E7, White can answer with F7.",
  ])
    assert.deepEqual(wrong(faithful), [], faithful);
  for (const [reply, points] of [
    // White's moves, given to Black outright, in passing or by implication.
    ["Play F7 to press the stone at C7.", ["F7"]],
    ["Play E7, then extend to F7.", ["F7"]],
    ["E7 is big, and F7 next builds a wall.", ["F7"]],
    ["You should follow with D3.", ["D3"]],
    ["If White blocks, play F7.", ["F7"]],
    ["E7 and F7 are the key points for you.", ["F7"]],
    ["play f7 now", ["F7"]],
    ["Black answers F7.", ["F7"]],
    // Black's move given to White.
    ["White answers E6.", ["E6"]],
    // A different move from the one on the board, or a reply from another line.
    ["Try C4 first.", ["C4"]],
    ["Play E7; White answers C5.", ["C5"]],
    ["Play E7; White answers G2.", ["G2"]],
  ] as const)
    assert.deepEqual(wrong(reply), points, reply);
  // For White the same line reads the other way round.
  const white = [plies("White E7, Black F7", "White", "White")];
  assert.deepEqual(wrongSides("Play E7; Black answers F7.", white, stones), []);
  assert.deepEqual(wrongSides("Play E7, then F7.", white, stones), ["F7"]);
});

const moves = [
  40, 20, 30, 21, 31, 22, 32, 23, 33, 24, 41, 25, 42, 26, 43, 27, 44, 28, 34,
  29,
];
const stored = (id: string, updated: number, change: Partial<Stored> = {}) =>
  unpack({
    id,
    mode: "solo",
    pos: { size: 9, moves },
    updated,
    resigned: 2,
    moments: [
      { ply: 2, best: 49, loss: 3.26, drop: 0.08 },
      { ply: 3, best: 50, loss: 9, drop: 0.3 },
      { ply: 10, best: 12, loss: 7.5, drop: 0.2 },
    ],
    ...change,
  })!;

test("the history tools hand over the record and the engine's marks, with no judgment added", () => {
  const games = [stored("old", 1000), stored("new", 2000, { resigned: 1 })];
  const tools = historyTools(games);
  const recent = tools.get_recent_games({}) as any[];
  assert.deepEqual(
    recent.map((g) => [g.game, g.result, g.you_won, g.rank_after]),
    [
      [1, "White wins · resignation", false, "22 kyu"],
      [2, "Black wins · resignation", true, "21 kyu"],
    ],
  );
  // Only the player's own moves: the mark on White's fourth move is Moku's.
  assert.deepEqual(recent[0].marked_mistakes, [
    {
      move_number: 3,
      played: "D6",
      engine_choice: "E4",
      points_lost: 3.3,
      winrate_lost_percent: 8,
    },
    {
      move_number: 11,
      played: "F5",
      engine_choice: "D8",
      points_lost: 7.5,
      winrate_lost_percent: 20,
    },
  ]);
  assert.equal(recent[0].moves, undefined);
  assert.match(
    (tools.get_recent_games({ limit: 1, include_moves: true }) as any[])[0]
      .moves,
    /^E5 C7 D6 /,
  );
  const blunders = tools.get_recurring_blunders() as any;
  assert.equal(blunders.games_reviewed, 2);
  assert.equal(blunders.mistakes_marked_by_katago, 4);
  // Costliest first, each with the board it was played on and the lead-up.
  assert.deepEqual(
    blunders.costliest.map((m: any) => [m.game, m.move_number, m.points_lost]),
    [
      [1, 11, 7.5],
      [2, 11, 7.5],
      [1, 3, 3.3],
      [2, 3, 3.3],
    ],
  );
  assert.deepEqual(
    {
      before: blunders.costliest[2].moves_just_before,
      black: blunders.costliest[2].black_stones,
      white: blunders.costliest[2].white_stones,
    },
    { before: "E5 C7", black: "E5", white: "C7" },
  );
  // Facts only: no field names a habit, a stage or a kind of mistake.
  assert.doesNotMatch(
    JSON.stringify([recent, blunders]),
    /habit|stage|pattern|shape|tenuki/i,
  );
});

test("rank moves game by game as the player's standing does, and a game exports as SGF", () => {
  const games: Game[] = [
    stored("a", 1),
    stored("b", 2),
    stored("c", 3, { resigned: 1 }),
    stored("short", 4, { pos: { size: 9, moves: moves.slice(0, 6) } }),
  ];
  const book = ledger(games);
  assert.deepEqual(book.steps.get("a"), { before: null, after: 21 });
  assert.deepEqual(book.steps.get("b"), { before: 21, after: 17 });
  assert.deepEqual(book.steps.get("c"), { before: 17, after: 18.2 });
  // Too short to count.
  assert.equal(book.steps.has("short"), false);
  assert.equal(book.standing.games, 3);
  assert.equal(
    sgf(
      stored("a", Date.UTC(2026, 11, 1), {
        pos: { size: 9, moves: [40, -1, 0] },
        resigned: undefined,
      }),
    ),
    "(;GM[1]FF[4]CA[UTF-8]AP[Moku]SZ[9]KM[6.5]RU[Chinese]PB[You]PW[Moku (KataGo)]DT[2026-12-01];B[ee];W[];B[aa])",
  );
});

const ask: Ask = {
  size: 9,
  mover: "Black",
  played: "G3",
  move_number: 3,
  voice: "coach",
  history: 2,
};
test("the reading comes first; the model then chooses its tools and may use several before it speaks", async () => {
  const asked: any[] = [];
  const steps = [["get_recurring_blunders"], ["get_recent_games"], []];
  const send = (async (_: unknown, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    asked.push(body);
    const calls = steps[asked.length - 1];
    return Response.json({
      choices: [
        {
          message: calls.length
            ? {
                content: null,
                reasoning_details: [{ type: "reasoning.encrypted", data: "x" }],
                tool_calls: calls.map((name, i) => ({
                  id: name + i,
                  function: { name, arguments: '{"limit":1}' },
                })),
              }
            : {
                content:
                  "As at F5 last game, G3 leaves E7 open; it cost 4.6 points.",
              },
        },
      ],
      usage: { prompt_tokens: 100, completion_tokens: 10, cost: 0.001 },
    });
  }) as typeof fetch;
  const turn = await coach(
    { OPENROUTER_API_KEY: "sk-test" },
    ask,
    {
      get_katago_reading: () => reading,
      ...historyTools([stored("old", 1000), stored("new", 2000)]),
    },
    send,
  );
  assert.equal(
    turn.text,
    "As at F5 last game, G3 leaves E7 open; it cost 4.6 points.",
  );
  assert.deepEqual(turn.calls, [
    "get_katago_reading",
    "get_recurring_blunders",
    "get_recent_games",
  ]);
  assert.equal(turn.requests, 3);
  assert.deepEqual(turn.spent, {
    prompt_tokens: 300,
    completion_tokens: 30,
    cost: 0.003,
  });
  // KataGo's reading is there before the first request, so nothing waits on
  // the model asking for it. Both history tools are offered, neither forced.
  assert.equal(
    asked[0].messages[2].content,
    "KataGo's reading: " + JSON.stringify(reading),
  );
  assert.deepEqual(
    asked[0].tools.map((t: any) => t.function.name),
    ["get_recent_games", "get_recurring_blunders"],
  );
  assert.equal(asked[0].tool_choice, undefined);
  // The model's own turn goes back to it whole, thinking included.
  assert.deepEqual(asked[1].messages[3].reasoning_details, [
    { type: "reasoning.encrypted", data: "x" },
  ]);
  assert.equal(
    asked[2].messages.filter((m: any) => m.role === "tool").length,
    2,
  );
  // A model that never stops calling tools is cut off after five requests.
  const endless = (async () =>
    Response.json({
      choices: [
        {
          message: {
            tool_calls: [{ id: "a", function: { name: "get_katago_reading" } }],
          },
        },
      ],
    })) as typeof fetch;
  const cut = await coach(
    { OPENROUTER_API_KEY: "k" },
    ask,
    { get_katago_reading: () => reading },
    endless,
  );
  assert.equal(cut.text, null);
  assert.equal(cut.requests, 5);
});

test("a lesson is pitched to the player, and says nothing about a level it doesn't know", async () => {
  assert.deepEqual(
    [30, 15, 14, 1, 0, -6, undefined, NaN].map((g) => levelOf(g)),
    ["beginner", "beginner", "kyu", "kyu", "dan", "dan", undefined, undefined],
  );
  const heard: string[] = [];
  const send = (async (_: unknown, init: RequestInit) => {
    const body = JSON.parse(init.body as string);
    heard.push(body.messages[1].content);
    assert.equal("tools" in body, false, "A guest's hint offers no history");
    return Response.json({ choices: [{ message: { content: "SILENT" } }] });
  }) as typeof fetch;
  for (const level of ["beginner", "dan", undefined] as const)
    await coach(
      { OPENROUTER_API_KEY: "k" },
      { ...ask, played: undefined, history: 0, mode: "hint", level },
      { get_katago_reading: () => reading },
      send,
    );
  assert.match(heard[0], /beginner, 30 to 15 kyu/);
  assert.match(heard[1], /a dan player/);
  assert.doesNotMatch(heard[2], /The player is/);
});

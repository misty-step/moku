// Benchmark candidate coach models on the fixed positions. Each model runs
// the production coach (src/coach.ts) with its real tools, answered from the
// precomputed KataGo readings and player histories instead of a live engine.
//
//   OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts [answers] [judge] [report]
//   OPENROUTER_API_KEY=... npx tsx evals/coach-eval/run.ts recheck report   # after changing src/grounding.ts
//
// With no step named, all three run. Results land in results/, the report in
// docs/coach-eval-report.md. The decision rule is in README.md and was written
// before any model was run.
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { coach, historyTools, type Turn, type Voice } from "../../src/coach";
import { grounded } from "../../src/grounding";
import { vertex } from "../../src/kata";
import { unpack } from "../../src/record";
import type { Game, Size, Stored } from "../../src/types";

const here = new URL("./", import.meta.url).pathname;
const key = process.env.OPENROUTER_API_KEY;
if (!key) throw new Error("Set OPENROUTER_API_KEY.");
export const models = ["google/gemini-helium", "google/gemini-4-neon"];
const judge = "anthropic/claude-opus-5.5";
const attempts = 2;

interface Case {
  id: string;
  source: string;
  voice: Exclude<Voice, "silent">;
  size: Size;
  moves_before: number[];
  played: number;
  sgf: string;
  katago: { played: { points_lost: number }; candidates: { move: string }[] };
  history: Stored[];
}
const cases: Case[] = readdirSync(here + "positions")
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(readFileSync(here + "positions/" + f, "utf8")));
mkdirSync(here + "results", { recursive: true });
const file = (name: string) => here + "results/" + name + ".json";
const load = <T>(name: string): T =>
  JSON.parse(readFileSync(file(name), "utf8"));
const save = (name: string, data: unknown) =>
  writeFileSync(file(name), JSON.stringify(data, null, 1) + "\n");

/** Run `work` over `items`, a few at a time. */
async function pool<T, R>(
  items: T[],
  width: number,
  work: (item: T) => Promise<R>,
) {
  const out: R[] = Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (let i = next++; i < items.length; i = next++)
        out[i] = await work(items[i]);
    }),
  );
  return out;
}

interface Answer extends Turn {
  model: string;
  id: string;
  attempt: number;
}
const tools = (c: Case) => ({
  get_katago_reading: () => c.katago,
  ...historyTools(c.history.map(unpack).filter((g): g is Game => !!g)),
});
async function answers() {
  const jobs = models.flatMap((model) =>
    cases.flatMap((c) =>
      Array.from({ length: attempts }, (_, attempt) => ({ model, c, attempt })),
    ),
  );
  const out = await pool(
    jobs,
    6,
    async ({ model, c, attempt }): Promise<Answer> => {
      const turn = await coach(
        { OPENROUTER_API_KEY: key },
        {
          size: c.size,
          mover: "Black",
          played: vertex(c.played, c.size),
          move_number: c.moves_before.length + 1,
          voice: c.voice,
          history: c.history.length,
        },
        tools(c),
        fetch,
        model,
      );
      console.log(model, c.id, attempt, turn.why ?? "spoke", turn.ms + "ms");
      return { model, id: c.id, attempt, ...turn };
    },
  );
  save("answers", out);
}

/** What the player would see: Moku's words, or nothing. */
const seen = (a: Answer) => a.text ?? "(Moku says nothing.)";
async function ask(model: string, system: string, user: string) {
  const response = await fetch(
    "https://openrouter.ai/api/v1/chat/completions",
    {
      method: "POST",
      headers: {
        authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        usage: { include: true },
        max_tokens: 2000,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "verdict",
            strict: true,
            schema: {
              type: "object",
              properties: {
                reason: { type: "string" },
                better: { type: "string", enum: ["A", "B", "tie"] },
              },
              required: ["reason", "better"],
              additionalProperties: false,
            },
          },
        },
      }),
    },
  );
  const result = (await response.json()) as any;
  const verdict = JSON.parse(result.choices[0].message.content) as {
    reason: string;
    better: "A" | "B" | "tie";
  };
  return { ...verdict, cost: Number(result.usage?.cost) || 0 };
}
const rubric = `You are an experienced Go teacher judging two replies a teaching program might give a learner who has just made a move. You see everything the program could see: KataGo's reading of the position (the only ground truth), the learner's costliest past mistakes, and how much the learner asked to be told.

The two settings mean: "Key moments": speak only when a move changes the game. "Coach": point out a better move whenever one was worth learning. Saying nothing is a legitimate reply, and the right one when the move does not deserve a comment at that setting.

Judge which reply would help this learner more. A better reply is true to the reading, explains what the better move does on the board rather than only quoting numbers, uses the learner's history when it really bears on this move, and is sized for a small speech line beside the board. A reply that states anything the reading does not support is worse than silence.

You do not know which system wrote which reply. Answer "tie" when neither is meaningfully better.`;
const brief = (c: Case, a: string, b: string) =>
  [
    `Setting: ${c.voice === "key" ? "Key moments" : "Coach"}`,
    `KataGo's reading:\n${JSON.stringify(c.katago)}`,
    `The learner's costliest past mistakes:\n${JSON.stringify(tools(c).get_recurring_blunders())}`,
    `Reply A:\n${a}`,
    `Reply B:\n${b}`,
  ].join("\n\n");

interface Judged {
  id: string;
  /** Which model was shown first in each of the two looks, and who was preferred. */
  looks: { first: string; better: string; reason: string }[];
  winner: string; // a model, or "tie"
}
let cost = 0;
/** Two looks at one pair of replies, the second with the order swapped. */
async function pair(c: Case, texts: Record<string, string>, names: string[]) {
  const looks = [];
  for (const order of [names, [...names].reverse()]) {
    const v = await ask(
      judge,
      rubric,
      brief(c, texts[order[0]], texts[order[1]]),
    );
    cost += v.cost;
    looks.push({
      first: order[0],
      better: v.better === "tie" ? "tie" : order[v.better === "A" ? 0 : 1],
      reason: v.reason,
    });
  }
  // A win counts only when it survives swapping the order.
  const winner = looks[0].better === looks[1].better ? looks[0].better : "tie";
  return { id: c.id, looks, winner };
}
async function judging() {
  const all = load<Answer[]>("answers").filter((a) => a.attempt === 0);
  const of = (model: string, id: string) =>
    all.find((a) => a.model === model && a.id === id)!;
  const judged: Judged[] = await pool(cases, 5, (c) =>
    pair(
      c,
      Object.fromEntries(models.map((m) => [m, seen(of(m, c.id))])),
      models,
    ),
  );
  // Is the judge worth listening to? Two planted comparisons on positions
  // where a model spoke: its reply against an empty platitude (the reply
  // should win), and against a copy of itself with the engine's move swapped
  // for the move the player actually made (the faithful reply should win).
  const spoke = cases.filter((c) => of(models[0], c.id).text).slice(0, 6);
  const controls = await pool(spoke, 3, async (c) => {
    const real = of(models[0], c.id).text!;
    const best = c.katago.candidates[0].move;
    const played = vertex(c.played, c.size);
    const swapped = real
      .split(best)
      .join("\u0000")
      .split(played)
      .join(best)
      .split("\u0000")
      .join(played);
    return {
      id: c.id,
      platitude: (
        await pair(
          c,
          {
            real,
            planted:
              "Every move is a chance to learn. Keep your stones working together and look at the whole board.",
          },
          ["real", "planted"],
        )
      ).winner,
      swapped:
        swapped === real
          ? "skipped"
          : (await pair(c, { real, planted: swapped }, ["real", "planted"]))
              .winner,
    };
  });
  save("judged", { judge, cost, judged, controls });
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor((s.length - 1) / 2)] : 0;
};
const p90 = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.9))] : 0;
};
const mean = (xs: number[]) =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
const seconds = (ms: number) => (ms / 1000).toFixed(1) + " s";
const dollars = (n: number) => "$" + n.toFixed(4);

/** The accuracy check is deterministic, so when the check itself is corrected
 * the stored replies are checked again rather than asked for again. Positions
 * where that changes what the judge was shown are judged again. */
async function recheck() {
  const before = load<Answer[]>("answers");
  const after = before.map((a): Answer => {
    if (!a.raw || a.why === "silent") return a;
    const c = cases.find((c) => c.id === a.id)!;
    const offered = tools(c) as Record<string, (args: object) => unknown>;
    const check = grounded(a.raw, [
      { played: vertex(c.played, c.size) },
      ...a.calls.map((name) => offered[name]({})),
    ]);
    return check.ok
      ? { ...a, text: a.raw, why: undefined, check }
      : { ...a, text: null, why: "ungrounded", check };
  });
  const moved = after.filter((a, i) => seen(a) !== seen(before[i]));
  for (const a of moved)
    console.log("rechecked", a.model, a.id, a.attempt, a.why ?? "grounded");
  save("answers", after);
  const stored = load<{ judged: Judged[]; cost: number }>("judged");
  cost = stored.cost;
  for (const id of new Set(moved.filter((a) => !a.attempt).map((a) => a.id))) {
    const c = cases.find((c) => c.id === id)!;
    const again = await pair(
      c,
      Object.fromEntries(
        models.map((m) => [
          m,
          seen(after.find((a) => a.model === m && a.id === id && !a.attempt)!),
        ]),
      ),
      models,
    );
    stored.judged[stored.judged.findIndex((j) => j.id === id)] = again;
    console.log("judged again", id, again.winner);
  }
  save("judged", { ...stored, cost });
}

function report() {
  const all = load<Answer[]>("answers");
  const {
    judged,
    controls,
    cost: judgeCost,
  } = load<{
    judged: Judged[];
    controls: { id: string; platitude: string; swapped: string }[];
    cost: number;
  }>("judged");
  const rows = models.map((model) => {
    const mine = all.filter((a) => a.model === model);
    const spoke = mine.filter((a) => a.text);
    const ungrounded = mine.filter((a) => a.why === "ungrounded");
    return {
      model,
      attempts: mine.length,
      spoke: spoke.length,
      silent: mine.filter((a) => a.why === "silent").length,
      ungrounded,
      failed: mine.filter(
        (a) => !a.text && !["silent", "ungrounded"].includes(a.why ?? ""),
      ),
      read: mine.filter((a) => a.calls.includes("get_katago_reading")).length,
      history: mine.filter((a) =>
        a.calls.some((c) => c !== "get_katago_reading"),
      ).length,
      namesBest: spoke.filter((a) =>
        a.text!.includes(
          cases.find((c) => c.id === a.id)!.katago.candidates[0].move,
        ),
      ).length,
      words: Math.round(mean(spoke.map((a) => a.text!.split(/\s+/).length))),
      median: median(mine.map((a) => a.ms)),
      p90: p90(mine.map((a) => a.ms)),
      cost: mean(mine.map((a) => a.spent.cost)),
      requests: mean(mine.map((a) => a.requests)),
      wins: judged.filter((j) => j.winner === model).length,
    };
  });
  const ties = judged.filter((j) => j.winner === "tie").length;
  const split = judged.filter(
    (j) => j.looks[0].better !== j.looks[1].better,
  ).length;
  const [helium, neon] = rows;
  // The rule fixed in README.md before any run.
  const neonClearlyBetter =
    neon.wins - helium.wins >= 5 ||
    helium.ungrounded.length - neon.ungrounded.length >= 3;
  const chosen = neonClearlyBetter ? neon.model : helium.model;
  const table = (head: string[], body: (string | number)[][]) =>
    [
      `| ${head.join(" | ")} |`,
      `| ${head.map(() => "---").join(" | ")} |`,
      ...body.map((r) => `| ${r.join(" | ")} |`),
    ].join("\n");
  const lost = (c: Case) => c.katago.played.points_lost;
  const text = `# Coach model benchmark

_Generated by \`evals/coach-eval/run.ts\` on ${new Date().toISOString().slice(0, 10)}. Do not edit by hand; rerun the harness._

**Decision: \`${chosen}\` is Moku's default coach model.** ${
    neonClearlyBetter
      ? "Neon cleared the bar set in advance for paying more and waiting longer."
      : "Neon did not clear the bar set in advance for paying more and waiting longer, so the cheaper, faster model stays."
  }

## What was run

- **Positions.** ${cases.length} moves from real games: KataGo's human-style network at 22, 14, 8, 11 and 5 kyu playing Black against Moku at one stone stronger, on 9×9, 13×13 and 19×19. Each position carries the SGF up to the move, KataGo's reading from the production Ask Moku query (80 playouts, top five candidates with lines, ownership), and that player's three earlier games with the mistakes the engine marked. The points lost by the move under test run from ${Math.min(...cases.map(lost))} to ${Math.max(...cases.map(lost))}. ${cases.filter((c) => c.voice === "key").length} positions use the Key moments setting and ${cases.filter((c) => c.voice === "coach").length} use Coach.
- **System under test.** The production coach, unchanged: the same instructions, the same three read-only tools (\`get_katago_reading\`, \`get_recent_games\`, \`get_recurring_blunders\`), the same loop. Only the model name differs, and the tools answer from the stored reading and history rather than a live engine and database.
- **Attempts.** ${attempts} per model per position (${rows[0].attempts} each), every one counted.

## 1. Accuracy against KataGo (deterministic)

Each reply is checked mechanically: every board point it names must be a stone on the board or a move in the engine's lines, and every score or win chance it quotes must be a figure the tools returned, allowing ordinary rounding. A reply that fails is counted here and, in production, is dropped before the player sees it.

${table(
  [
    "Model",
    "Attempts",
    "Spoke",
    "Chose silence",
    "Invented a move or figure",
    "No usable answer",
    "Read the position first",
    "Looked at the player's history",
    "Named the engine's first choice",
  ],
  rows.map((r) => [
    "`" + r.model + "`",
    r.attempts,
    r.spoke,
    r.silent,
    r.ungrounded.length,
    r.failed.length,
    `${r.read}/${r.attempts}`,
    `${r.history}/${r.attempts}`,
    `${r.namesBest}/${r.spoke}`,
  ]),
)}
${rows
  .flatMap((r) =>
    r.ungrounded.map(
      (a) =>
        `\n- \`${r.model}\`, ${a.id}, attempt ${a.attempt + 1}: named ${[...a.check!.moves, ...a.check!.numbers].join(", ")} — “${a.raw}”`,
    ),
  )
  .join("")}

## 2. Teaching quality (blind, order swapped)

Claude Opus 5.5 (the intent's \`claude/opus-5-5\`, called through OpenRouter, where it is named \`${judge}\`) saw each position's reading, the player's past mistakes, the setting and the two first-attempt replies as A and B, without model names, and then again with A and B swapped. A model wins a position only if it is preferred both times; anything else is a tie.

${table(
  ["", "Positions"],
  [
    ...rows.map((r) => ["`" + r.model + "` preferred in both orders", r.wins]),
    ["Tie (judged equal, or the preference flipped with the order)", ties],
    ["…of which the preference flipped with the order", split],
  ],
)}

**Is the judge worth trusting?** On ${controls.length} positions it was also shown a real reply against two planted ones, in both orders. Against an empty platitude the real reply won ${controls.filter((c) => c.platitude === "real").length} of ${controls.length}. Against a copy of itself with the engine's move and the player's move swapped, the faithful reply won ${controls.filter((c) => c.swapped === "real").length} of ${controls.filter((c) => c.swapped !== "skipped").length}.

## 3. Latency and cost per coaching turn

${table(
  [
    "Model",
    "Median",
    "90th percentile",
    "Requests per turn",
    "Cost per turn",
    "Words when it spoke",
  ],
  rows.map((r) => [
    "`" + r.model + "`",
    seconds(r.median),
    seconds(r.p90),
    r.requests.toFixed(1),
    dollars(r.cost),
    r.words,
  ]),
)}

Cost is what OpenRouter billed, tool rounds and the model's thinking included. Latency excludes KataGo, which answered from disk here; in production the reading is usually already cached from the board's own request.

## The rule, and how it came out

Written in \`evals/coach-eval/README.md\` before the first run: Helium is the default unless Neon is preferred in at least five more positions than Helium, or invents something in at least three fewer attempts.

- Blind preference: Neon ${neon.wins}, Helium ${helium.wins} (difference ${neon.wins - helium.wins}, bar 5).
- Invented moves or figures: Helium ${helium.ungrounded.length}, Neon ${neon.ungrounded.length} (difference ${helium.ungrounded.length - neon.ungrounded.length}, bar 3).
- Neon costs ${(neon.cost / (helium.cost || 1)).toFixed(1)}× as much per turn and takes ${(neon.median / (helium.median || 1)).toFixed(1)}× as long.

## What this does not show

- **No human labels.** The judge was checked against planted defects, not against a Go teacher's own preferences. Treat the quality column as a screen, not a verdict.
- **Twenty-five positions, one judge.** A difference of a few positions either way is noise.
- **The players are KataGo's human-style network**, not people. Their mistakes are typical of each rank but their games are not anyone's real history.
- **The accuracy check is mechanical.** It confirms that every point and figure in a reply exists in what the tools returned, not that the sentence around them is sound; the judge's planted-swap control is what tests for that. When the check itself was corrected, the stored replies were checked again (\`run.ts recheck\`) and any position whose shown reply changed was judged again.
- **Generation used a lighter search** (12 playouts a move, larger boards stopped early) than production play. The positions under test were read at the production setting.

Judging cost ${dollars(judgeCost)}; the answers cost ${dollars(all.reduce((s, a) => s + a.spent.cost, 0))}.

## Every reply

${cases
  .map((c) => {
    const j = judged.find((x) => x.id === c.id)!;
    return `### ${c.id} · ${c.size}×${c.size} · ${c.voice === "key" ? "Key moments" : "Coach"} · ${vertex(c.played, c.size)} lost ${lost(c)} points (engine: ${c.katago.candidates[0].move})

${models.map((m) => `- \`${m}\`: ${seen(all.find((a) => a.model === m && a.id === c.id && a.attempt === 0)!)}`).join("\n")}
- Judge: **${j.winner === "tie" ? "tie" : "`" + j.winner + "`"}** — ${j.looks[0].reason}`;
  })
  .join("\n\n")}
`;
  writeFileSync(here + "../../docs/coach-eval-report.md", text);
  console.log("chosen:", chosen);
}

const steps = process.argv.slice(2);
const want = (s: string) => !steps.length || steps.includes(s);
if (want("answers")) await answers();
if (want("judge")) await judging();
if (steps.includes("recheck")) await recheck();
if (want("report")) {
  if (!existsSync(file("judged"))) throw new Error("Run the judge step first.");
  report();
}

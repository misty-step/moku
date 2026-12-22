// What a player does with puzzles, passes and New game, on a laptop and a
// phone in both themes. Needs the engine but no account.
import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile, readdir } from "node:fs/promises";
import { version } from "../package.json";

const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const files = (await readdir("data/puzzles")).filter((f) => f.endsWith(".json"));
const bank: any[] = (
  await Promise.all(
    files.map(async (f) => JSON.parse(await readFile("data/puzzles/" + f, "utf8"))),
  )
).flatMap((f) =>
  // The beginner file is the first rung, whatever its own ranks say.
  f.puzzles.map((x: any) =>
    f.version.startsWith("moku-beginner") ? { ...x, rank_tier: "beginner" } : x,
  ),
);
const rungs: Record<string, string> = {
  beginner: "Beginner",
  "25k": "25 kyu",
  "15k": "15 kyu",
  "10k": "10 kyu",
  "5k": "5 kyu",
  "1k": "1 kyu",
  "3d+": "3 dan+",
};
const total = bank.length;
const spoken = total.toLocaleString("en");
const values = (key: string) => [...new Set(bank.map((x) => String(x[key])))];
const browser = await chromium.launch({ channel: "chrome", headless: false });
const btn = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: typeof name === "string" });

async function check(width: number, height: number, scheme: "light" | "dark") {
  const phone = width < 500;
  const id = `${width}-${scheme}`;
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 Chrome/151 Safari/537.36 MistyStep-QA/1.0",
    viewport: { width, height },
    colorScheme: scheme,
    hasTouch: phone,
    isMobile: phone,
  });
  const p = await context.newPage();
  p.setDefaultTimeout(12_000);
  const errors: string[] = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const loaded: string[] = [];
  p.on("request", (r) => loaded.push(r.url()));
  const shot = (name: string) =>
    p.screenshot({ path: `${dir}/${name}-${id}.png` });
  const press = async (point: string) => {
    const at = p.locator(".intersection").and(btn(p, new RegExp(`^${point}(,|$)`)));
    await at.waitFor();
    const box = (await at.boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    if (!phone) return p.mouse.click(x, y);
    await p.touchscreen.tap(x, y);
    // A tight grid marks first and plays on the second tap.
    if (await p.locator(".tap-again").count()) await p.touchscreen.tap(x, y);
  };
  const noScroll = async (where: string) =>
    assert(
      await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      where + " scrolls sideways",
    );

  await p.goto(url);
  await p.getByText("Your turn", { exact: true }).waitFor();
  assert(!loaded.some((u) => /verified_puzzles/.test(u)), "Play loads no puzzles");

  // Pass while Moku plays on: never a promise that the next pass counts.
  await press("E5");
  for (const point of ["C3", "G7"]) {
    await p.getByText("Your turn", { exact: true }).waitFor();
    await btn(p, "Pass").click();
    if (phone) await btn(p, "Confirm").click();
    await p.getByText(/I played .* so the game goes on/).waitFor();
    const copy = await p.locator(".across").innerText();
    assert.match(copy, /We count once we both pass in a row/);
    assert.doesNotMatch(copy, /pass again|ready to count/i);
    if (point === "C3") await shot("pass");
    await btn(p, /^New game/).waitFor();
    const free = p.locator(".intersection").and(btn(p, point));
    if (await free.count()) await press(point);
  }
  const button = (await btn(p, /^New game/).boundingBox())!;
  assert(button.height >= 44 && button.x + button.width <= width && button.y >= 0);
  await noScroll("Play");
  await btn(p, /^New game/).click();
  await btn(p, "13 × 13").waitFor();
  await btn(p, "Close").click();

  // The game as it stands, to be found just so after the puzzles.
  await p.getByText("Your turn", { exact: true }).waitFor();
  const saved = () =>
    p.evaluate(() => JSON.parse(localStorage.games)[0].pos.moves as number[]);
  const game = await saved();
  assert.equal(game[0], 40, "E5 opened the game");

  // The list and its filters, quickly, and whatever an older bank left behind.
  await p.evaluate(() => (localStorage.puzzleFilter = '{"tier":"1d+"}'));
  // A dropped connection says so, and Try again really asks again.
  await p.route(/verified_puzzles/, (r) => r.abort());
  await btn(p, "Puzzles").click();
  await p.getByText("The puzzles didn’t load.").waitFor();
  await btn(p, "Try again").click();
  await p.getByText("The puzzles didn’t load.").waitFor();
  await p.unroute(/verified_puzzles/);
  const asked = Date.now();
  await btn(p, "Try again").click();
  await p.getByText(`0 of ${spoken} solved`).waitFor();
  assert(loaded.some((u) => /verified_puzzles/.test(u)), "The bank came now");
  console.log(`${id}: the list took ${Date.now() - asked} ms`);
  const cards = p.locator(".puzzle-card");
  // A newcomer Moku meets at 24 kyu starts on puzzles for 25 kyu, each with its
  // own number and a goal you can picture.
  for (let i = 0; i < 8; i++) {
    const said = await cards.nth(i).innerText();
    assert.match(said, new RegExp(`Puzzle ${i + 1}\\n`));
    assert.match(said, /(Capture|Save|Trap|Connect|Keep|Win) /);
    assert.match(said, /Beginner/);
    assert.doesNotMatch(said, /best move/i);
  }
  const pick = async (label: string, value: string) =>
    p.getByLabel(label, { exact: true }).selectOption(value);
  const matching = p.locator(".matching");
  const rung = (v: string) =>
    p.locator(".ladder button").filter({ hasText: new RegExp("^" + v.replace("+", "\\+") + " ") });
  assert.deepEqual(
    await p.locator(".ladder button").evaluateAll((all) =>
      all.map((b) => b.textContent),
    ),
    ["All ranks " + spoken].concat(
      Object.entries(rungs).map(
        ([k, name]) => `${name} ${bank.filter((x) => x.rank_tier === k).length}`,
      ),
    ),
  );
  for (const [k, name] of Object.entries(rungs)) {
    await rung(name).click();
    const n = bank.filter((x) => x.rank_tier === k).length;
    await matching.getByText(new RegExp(`^${n} puzzles? · 0 solved`)).waitFor();
  }
  // Rank, board and theme together, and the same again after a reload.
  await rung("10 kyu").click();
  await pick("Board", "13");
  await pick("Theme", "semeai");
  const both = bank.filter(
    (x) => x.rank_tier === "10k" && x.board_size === 13 && x.tactical_tag === "semeai",
  ).length;
  await matching.getByText(`${both} puzzles · 0 solved`).waitFor();
  await p.reload();
  await matching.getByText(`${both} puzzles · 0 solved`).waitFor();
  assert.equal(await rung("10 kyu").getAttribute("aria-pressed"), "true");
  await shot("filtered");
  await btn(p, "Clear filters").click();
  // Pages, never one long scroll.
  await p.getByText(`Page 1 of ${Math.ceil(total / 24)}`).waitFor();
  await btn(p, "Next").click();
  await cards.first().getByText("Puzzle 25", { exact: true }).waitFor();
  assert.equal(await cards.count(), 24);
  const second = cards.nth(3);
  const kept = await second.innerText();
  await second.click();
  await p.locator(".verdict").waitFor();
  await p.goBack();
  assert.equal(await second.innerText(), kept, "Back to the page you left");
  await btn(p, "Previous").click();
  for (const [label, key] of [
    ["Board", "board_size"],
    ["Theme", "tactical_tag"],
  ] as const) {
    for (const v of values(key)) {
      await pick(label, v);
      const n = bank.filter((x: any) => String(x[key]) === v).length;
      await matching.getByText(new RegExp(`^${n} puzzles? · 0 solved`)).waitFor();
    }
    await pick(label, "");
  }
  await shot("list");

  // A 19 × 19 trap plays its exact refutation.
  await pick("Board", "19");
  assert.equal(await cards.count(), 24);
  await noScroll("Puzzles");
  const open = async (card: any) => {
    await card.click();
    await p.locator(".verdict").waitFor();
    return bank.find((x: any) => p.url().endsWith(x.id));
  };
  const heading = p.locator(".verdict strong");
  const seen = new Set<string>();
  const words = async (state: string) => {
    await p.locator(".verdict").getByText(state, { exact: true }).waitFor();
    const said = await p.locator(".verdict p").innerText();
    assert(!seen.has(said), "Repeated: " + said);
    seen.add(said);
  };
  // One that fails on points: winning chances hardly move.
  const points = bank.find(
    (x) => x.board_size === 13 && x.traps[0].winrate_drop < 0.01,
  );
  await p.goto(`${url}/#puzzles/${points.id}`);
  await p.locator(".verdict").waitFor();
  await press(points.traps[0].move);
  await words("That’s a trap");
  assert.match(
    await p.locator(".verdict p").innerText(),
    new RegExp(`costs (Black|White) about ${Math.round(points.traps[0].score_drop)} points`),
  );
  const count = points.traps[0].refutation_pv.length + 1;
  await p.getByText(`move ${count} of ${count}`).waitFor({ timeout: 12_000 });
  await shot("trap-points");
  await btn(p, "Back to puzzles").click();
  const board19 = await open(cards.first());
  const still = (await p.locator(".board").boundingBox())!;
  const steady = async (when: string) =>
    assert.deepEqual(await p.locator(".board").boundingBox(), still, when);
  await noScroll("A puzzle");
  const trap = board19.traps[0];
  await press(trap.move);
  await words("That’s a trap");
  const line = [trap.move, ...trap.refutation_pv];
  await p
    .getByText(`move ${line.length} of ${line.length}`)
    .waitFor({ timeout: 12_000 });
  const played = await p.locator(".stone.read").evaluateAll((stones) =>
    stones
      .map((s) => ({
        n: Number(s.textContent),
        at: s.parentElement!.getAttribute("aria-label")!.split(",")[0],
      }))
      .sort((a, b) => a.n - b.n),
  );
  // Stones captured on the way are off the board; every other is as listed.
  assert(played.length >= 2);
  for (const { n, at } of played) assert.equal(at, line[n - 1]);
  await steady("The trap moved the board");
  await shot("trap");
  await btn(p, "Try again").click();
  await btn(p, "Hint").click();
  await words("Hint");
  await steady("The hint moved the board");
  // Any legal point that is neither the answer nor a listed trap.
  const known = [board19.solution_move, ...board19.traps.map((t: any) => t.move)];
  const other = await p
    .locator('.intersection[aria-disabled="false"]')
    .evaluateAll(
      (all, known) =>
        all.map((b) => b.getAttribute("aria-label")!).find((l) => !known.includes(l))!,
      known,
    );
  await press(other);
  await words("Not that one");
  await btn(p, "Hint").click();
  await btn(p, "Show answer").click();
  await words("The answer");
  await press(board19.solution_move);
  await words("Solved");
  assert.equal(await heading.innerText(), "Solved");
  await steady("Solving moved the board");
  await shot("solved");
  await p.reload();
  await p.locator(".across .solved-badge").waitFor();
  await btn(p, "Back to puzzles").click();
  await p.getByText(`1 of ${spoken} solved`).waitFor();
  await cards.first().locator(".solved-badge").waitFor();
  assert.equal(await p.locator(".solved-badge").count(), 1);
  assert(p.url().endsWith("#puzzles"));

  // The end of a small set says so, and the way back is the list.
  await btn(p, "Clear filters").click();
  await pick("Theme", "ko");
  const few = bank.filter((x) => x.tactical_tag === "ko").length;
  for (let i = 0; i < few; i++) {
    const now = i
      ? bank.find((x: any) => p.url().endsWith(x.id))
      : await open(cards.first());
    await press(now.solution_move);
    await p.locator(".across .solved-badge").waitFor();
    await btn(p, i === few - 1 ? "Finish" : "Next").click();
    if (i < few - 1)
      await p.getByText(new RegExp(`${i + 2} of ${few}`)).waitFor();
  }
  await p.getByRole("heading", { name: "Set complete" }).waitFor();
  await p.getByText(`You’ve solved all ${few} puzzles in this set.`).waitFor();
  await shot("complete");
  await btn(p, "Back to puzzles").click();
  await p.getByText(`${few + 1} of ${spoken} solved`).waitFor();
  await p.reload();
  await p.getByText(`${few + 1} of ${spoken} solved`).waitFor();
  // The browser's own Back also leaves a puzzle for the list.
  await cards.first().click();
  await p.locator(".verdict").waitFor();
  await p.goBack();
  await cards.first().waitFor();
  // Mid-puzzle, Puzzles in the rail is the way back too; the game is untouched.
  await cards.first().click();
  await p.locator(".verdict").waitFor();
  await btn(p, "Puzzles").click();
  await cards.first().waitFor();
  await btn(p, "Play").click();
  await p.getByText("Move " + game.length, { exact: true }).waitFor();
  assert.deepEqual(await saved(), game);
  await btn(p, "Settings").click();
  await p.getByText("Moku " + version).waitFor();
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`PASS puzzles, passes and New game at ${width}×${height}, ${scheme}`);
}

const runs = await Promise.allSettled([
  check(1440, 900, "light"),
  check(1440, 900, "dark"),
  check(390, 844, "light"),
  check(390, 844, "dark"),
]);
await browser.close();
for (const r of runs) if (r.status === "rejected") console.error(r.reason);
process.exit(runs.some((r) => r.status === "rejected") ? 1 : 0);

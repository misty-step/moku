// npm run build && npx tsx tests/skill-map-browser.ts
// Optional baseline from an earlier build: ... tests/skill-map-browser.ts /path/to/dist
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { preview } from "vite";
import { initial, play } from "../src/go";
import { pointIndex } from "../src/geometry";

const before = !!process.argv[2];
const dir = process.env.MOKU_PROOF_DIR ?? "test-results/skills";
await mkdir(dir, { recursive: true });
const bank = JSON.parse(
  await readFile("data/puzzles/moku_verified_puzzles.json", "utf8"),
).puzzles as {
  id: string;
  tactical_tag: string;
  solution_move: string;
  traps: { move: string }[];
}[];

// Synthetic records, never precomputed scores. Use legal moves and real puzzle IDs.
function library(rich: boolean) {
  const active = {
    id: "table",
    mode: "local",
    updated: 100,
    pos: {
      size: 9,
      moves: "C7 G3 G7 C3 E6 D3 F3 E4 D6 E3 F4 D5"
        .split(" ")
        .map((v) => pointIndex(v, 9)),
    },
  };
  const games = Array.from({ length: rich ? 6 : 1 }, (_, n) => {
    let p = initial(9),
      seed = n + 1;
    const checks = [],
      moments = [];
    for (let ply = 0; ply < 44; ply++) {
      let next;
      do {
        seed = (seed * 16807) % 2147483647;
        next = play(p, seed % 81);
      } while (!next);
      if (p.turn === 1) {
        const steady = (ply / 2 + n) % (ply < 10 ? 4 : 2) !== 0;
        checks.push([ply, next.moves[ply], steady]);
        if (!steady)
          moments.push({
            ply,
            best: p.board.findIndex(
              (_, i) => i !== next.moves[ply] && play(p, i),
            ),
            loss: 3,
            drop: 0.07,
          });
      }
      p = next;
    }
    return {
      id: "solo" + n,
      mode: "solo",
      updated: n + 1,
      pos: { size: 9, moves: p.moves },
      resigned: n % 3 ? 1 : 2,
      checks,
      moments,
    };
  });
  const starts = ["atari-capture", "life-and-death"].flatMap((theme, index) =>
    bank
      .filter((e) => e.tactical_tag === theme)
      .slice(0, rich ? 10 : index + 1)
      .map(({ id }, i) => ({ id, theme, first: i < (index ? 4 : 8) })),
  );
  return {
    current: active.id,
    games: JSON.stringify([active, ...games]),
    solved: JSON.stringify(starts.map((s) => s.id)),
    puzzleStarts: JSON.stringify(starts),
  };
}
const server = await preview({
  build: { outDir: process.argv[2] || "dist" },
  preview: { host: "127.0.0.1", port: 0 },
});
const url = server.resolvedUrls!.local[0];
const browser = await chromium.launch({ channel: "chrome" });
console.log("Chrome", browser.version());
try {
  if (!before) {
    // Exercise recording via the board, not just the seeded profile.
    const p = await browser.newPage({
      userAgent: "Mozilla/5.0 Chrome/151 Safari/537.36 MistyStep-QA/1.0",
      reducedMotion: "reduce",
    });
    p.setDefaultTimeout(5000);
    const button = (name: string) =>
      p.getByRole("button", { name, exact: true });
    await p.route("**/api/**", (r) =>
      r.fulfill({
        json: r.request().url().endsWith("/moku/move")
          ? {
              move: 20,
              you: {
                played: 40,
                ply: 0,
                best: { move: 21 },
                loss: 2.1,
                drop: 0.01,
              },
            }
          : {
              user: null,
              ready: true,
              coach: false,
              signIn: { on: false, email: false },
            },
      }),
    );
    await p.goto(url);
    await button("E5").click();
    await p.waitForFunction(
      () => JSON.parse(localStorage.games)[0].checks?.length,
    );
    assert.deepEqual(
      await p.evaluate(() => JSON.parse(localStorage.games)[0].checks),
      [[0, 40, false]],
    );
    await button("Undo").click();
    await p.waitForFunction(
      () => JSON.parse(localStorage.games)[0].checks.length === 0,
    );
    const examples = bank
      .filter((e) => e.tactical_tag === "atari-capture")
      .slice(0, 5);
    for (const [i, probe] of examples.entries()) {
      await p.goto(url + "#puzzles/" + probe.id);
      await p.locator(".puzzle").waitFor();
      if (i === 0) await button("Hint").click();
      if (i === 1) await button(probe.traps[0].move).click();
      if (i < 2) await p.reload();
      await button(probe.solution_move).click();
      await p.locator(".across .solved-badge").waitFor();
    }
    await p.reload();
    await p.locator(".across .solved-badge").waitFor();
    await button("Settings").click();
    await p.getByRole("button", { name: /^Your progress/ }).click();
    const map = p.locator(".skill-map");
    assert.equal(await map.locator("circle").count(), 1);
    assert.equal(await map.locator(".skill-area").count(), 0);
    assert.equal(await map.locator(".skill-value").innerText(), "3.0");
    assert.match(await map.innerText(), /3 of 5 puzzles/);
    await p.setViewportSize({ width: 390, height: 844 });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: dir + "/partial.png" });
    console.log(
      "Move verdict, undo, hints, trap, reload and partial map passed",
    );
    await p.close();
  }
  for (const width of [390, 1440])
    for (const rich of [true, false])
      for (const colorScheme of ["light", "dark"] as const) {
        const name = [
          before ? "before" : "after",
          width,
          rich ? "rich" : "sparse",
          colorScheme,
        ].join("-");
        const p = await browser.newPage({
          userAgent: "Mozilla/5.0 Chrome/151 Safari/537.36 MistyStep-QA/1.0",
          viewport: { width, height: width === 390 ? 844 : 960 },
          isMobile: width === 390,
          hasTouch: width === 390,
          colorScheme,
          reducedMotion: "reduce",
          deviceScaleFactor: 2,
        });
        p.setDefaultTimeout(4000);
        const errors: string[] = [];
        p.on("pageerror", (e) => errors.push(e.message));
        await p.route("**/api/**", (r) =>
          r.fulfill({
            json: {
              user: null,
              ready: true,
              coach: false,
              signIn: { on: false, email: false },
            },
          }),
        );
        await p.addInitScript(
          (data) => Object.assign(localStorage, data),
          library(rich),
        );
        await p.goto(url);
        await p.getByRole("button", { name: "Settings", exact: true }).click();
        await p.getByRole("button", { name: /^Your progress/ }).click();
        const panel = p.getByRole("dialog", { name: "Your progress" });
        await panel.waitFor();
        await p.evaluate(() => document.fonts.ready);
        await p.screenshot({
          path: dir + "/" + name + ".png",
          animations: "disabled",
        });
        console.log(name, await panel.boundingBox());
        if (width === 1440) {
          const box = await panel.boundingBox();
          assert(box);
          await p.screenshot({
            path: dir + "/" + name + "-panel.png",
            clip: box,
          });
        }
        assert.deepEqual(errors, []);
        assert(
          await panel.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth &&
              document.documentElement.scrollWidth <= innerWidth &&
              el.scrollTop === 0,
          ),
        );
        if (!before) {
          const map = panel.locator(".skill-map");
          assert.deepEqual(
            await map.locator(".skill-value").allInnerTexts(),
            rich ? ["4.8", "4.0", "2.0", "2.5", "3.7"] : [],
          );
          if (!rich) {
            assert.match(await map.innerText(), /Uncalibrated/);
            assert.match(
              await map.innerText(),
              /Needs 2 more games and 5 more moves/,
            );
            assert.match(await map.innerText(), /Needs 3 more puzzles/);
          }
          assert.equal(await map.locator("circle").count(), rich ? 5 : 0);
          assert.equal(await map.locator(".skill-area").count(), rich ? 1 : 0);
          assert(
            await map.evaluate(
              (el) => el.getBoundingClientRect().bottom <= innerHeight,
            ),
          );
          await map.locator("summary").click();
          await map
            .locator("details")
            .evaluate((e) => e.scrollIntoView({ block: "end" }));
          if (width === 390 && rich && colorScheme === "light")
            await p.screenshot({ path: dir + "/" + name + "-details.png" });
          assert(
            await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
          );
          if (rich && width === 390) {
            await panel.getByRole("button", { name: "I know my rank" }).click();
            const check = p.getByRole("dialog", { name: "Find my rank" });
            await check.getByRole("combobox").selectOption("-8");
            await check.getByRole("button", { name: "Use this rank" }).click();
            await check.getByText("Your starting rank").waitFor();
            assert.match(await check.innerText(), /9 dan, the highest level/);
            await check.getByRole("button", { name: "Close" }).click();
            await p
              .getByRole("button", { name: "Settings", exact: true })
              .click();
            await p.getByRole("button", { name: /^Your progress/ }).click();
            await panel.getByText(/Starting estimate/).waitFor();
            assert.equal(await panel.locator(".skill-value").count(), 5);
            await p.screenshot({
              path: dir + "/placement-" + colorScheme + ".png",
            });
          }
        }
        await p.close();
      }
} finally {
  await browser.close();
  await server.close();
}

// Run against the local Worker. Restore a real self-play record just after
// White passed. The app plays the second pass and requests live ownership.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const moves = [
  40, 59, 42, 32, 41, 39, 48, 58, 30, 38, 57, 29, 20, 21, 31, 33, 22, 12, 11, 2,
  13, 19, 10, 4, 66, 3, 5, 9, 1, 27, 46, 37, 47, 45, 61, -1,
];
const browser = await chromium.launch({ channel: "chrome", headless: false });
// Name widths to run some of them: npx tsx tests/scoring-browser.ts 390 1280
const only = process.argv.slice(2).map(Number);
try {
  for (const [width, height] of [
    [1280, 844],
    [390, 844],
    [960, 720],
    [1024, 768],
    [1100, 760],
    [1180, 720],
    [1440, 900],
    [720, 800],
    [844, 390],
  ].filter(([width]) => !only.length || only.includes(width)))
    // Both themes share the engine, so they run side by side.
    await Promise.all(
      (["light", "dark"] as const).map(async (colorScheme) => {
        const page = await browser.newPage({
          viewport: { width, height },
          userAgent: "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0",
          colorScheme,
        });
        const errors: string[] = [];
        page.on("pageerror", (err) => errors.push(err.message));
        const button = (name: string | RegExp) =>
          page.getByRole("button", { name, exact: typeof name === "string" });
        const click = async (...names: (string | RegExp)[]) => {
          for (const n of names) {
            await button(n).click();
            // Narrow screens ask for a second tap before passing.
            if (n === "Pass" && width < 640) await button("Confirm").click();
          }
        };
        const shot = async (name: string) => {
          await page.mouse.move(0, 0);
          await page.waitForTimeout(700);
          assert(
            await page.evaluate(
              () =>
                document.body.scrollWidth <= innerWidth &&
                document.body.scrollHeight <= innerHeight,
            ),
          );
          await page.screenshot({
            path: dir + "/" + name + "-" + width + "-" + colorScheme + ".png",
          });
        };
        const saved = async () =>
          page.evaluate(() => JSON.parse(localStorage.games)[0]);
        const ready = async () => {
          await page.locator(".count-actions .primary:enabled").waitFor();
        };
        const layout = () =>
          page
            .locator(".board,.count-actions button,.count-details th")
            .evaluateAll((els) =>
              els.map((e) => e.getBoundingClientRect().toJSON()),
            );
        const stones = page.locator(".intersection");
        await page.goto(url);
        await button("Pass").waitFor();
        await page.evaluate((moves) => {
          localStorage.games = JSON.stringify([
            {
              id: "game",
              mode: "solo",
              updated: Date.now(),
              pos: { size: 9, moves },
            },
          ]);
        }, moves);
        await page.reload();
        const response = page.waitForResponse((r) =>
          r.url().endsWith("/api/moku/score"),
        );
        await click("Pass");
        assert.equal((await (await response).json()).ownership.length, 81);
        await ready();
        assert((await page.locator(".cross").count()) > 0);
        assert((await page.locator(".land").count()) > 0);
        await shot("count");
        if (width >= 960) {
          const board = (await page.locator(".board").boundingBox())!;
          const tally = (await page.locator(".count-details").boundingBox())!;
          assert(board.width >= 470 && board.x + board.width < tally.x);
        }
        const initial = await layout();
        const before = await page.locator(".count-heading strong").innerText();
        await stones.nth(38).press("Enter");
        assert.equal(await button("Accept score").count(), 0);
        assert.notEqual(
          await page.locator(".count-heading strong").innerText(),
          before,
        );
        await shot("dispute");
        assert.deepEqual(await layout(), initial);
        await click("Reset to Moku’s count");
        assert.equal(
          await page.locator(".count-heading strong").innerText(),
          before,
        );
        await stones.nth(40).click();
        await click("Resume play");
        await button("Pass").waitFor({ state: "visible" });
        await button("Pass").click({ trial: true });
        assert.deepEqual((await saved()).pos.moves, moves);
        await click("Pass");
        await ready();
        await click("Accept score");
        await click("Score");
        await page.getByText("Final score", { exact: true }).waitFor();
        await shot("result");
        await page.reload();
        assert((await saved()).dead.length > 0);
        await click(
          "New game",
          /^Pass & Play/,
          "B9",
          "H1",
          "A8",
          "J2",
          "C9",
          "J1",
          "Pass",
          "Pass",
        );
        await ready();
        assert.equal(await page.locator(".cross").count(), 0);
        await stones.nth(1).click();
        assert.equal(await page.locator(".cross").count(), 2);
        await shot("shared");
        await click("Resume play", "Pass", "Pass");
        await stones.nth(1).click();
        await click("Accept score");
        assert.deepEqual((await saved()).dead, [1, 2]);
        // Settled walls, White A8 trapped in Black territory, E5 neutral.
        await page.evaluate(() => {
          localStorage.games = JSON.stringify([
            {
              id: "walls",
              mode: "local",
              updated: Date.now(),
              pos: {
                size: 9,
                moves: [
                  2, 5, 11, 14, 20, 23, 29, 32, 38, 41, 47, 50, 56, 59, 65, 68,
                  74, 77, 3, 9,
                ],
              },
            },
          ]);
        });
        await page.reload();
        await click("Pass", "Pass");
        await ready();
        assert.equal(await stones.nth(9).locator(".cross").count(), 1);
        assert.equal(await stones.nth(40).locator(".land").count(), 0);
        assert.deepEqual(
          await page.locator(".count-details td:last-child").allTextContents(),
          ["28", "42½"],
        );
        await shot("walls");
        await stones.nth(9).click();
        await click("Accept score");
        assert.deepEqual((await saved()).dead, []);
        await page.route("**/api/moku/score", (r) => r.abort());
        await page.evaluate((moves) => {
          localStorage.games = JSON.stringify([
            {
              id: "offline",
              mode: "solo",
              updated: Date.now(),
              pos: { size: 9, moves },
            },
          ]);
        }, moves);
        await page.reload();
        await click("Pass");
        await ready();
        assert.equal(await page.locator(".cross").count(), 0);
        await page.getByText(/couldn’t check/).waitFor();
        await stones.nth(38).click();
        assert.equal(await page.locator(".cross").count(), 4);
        await shot("manual");
        await click("Accept score");
        await button("Score").waitFor();
        assert.deepEqual(errors, []);
        console.log(
          "PASS",
          width,
          colorScheme,
          "ownership, reset, resume, agreement, new game, local, outage",
        );
        await page.close();
      }),
    );
} finally {
  await browser.close();
}

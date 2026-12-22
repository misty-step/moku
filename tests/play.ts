// The parts of a game a hand feels: aiming with a finger or a trackpad, every
// edge and corner, leaving a game and starting the next. Needs no account.
import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const userAgent = "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0";
const browser = await chromium.launch({ channel: "chrome", headless: false });
const errors: string[] = [];
const open = async (options: Parameters<typeof browser.newContext>[0]) => {
  const page = await (
    await browser.newContext({ userAgent, ...options })
  ).newPage();
  page.setDefaultTimeout(45_000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByText("Your turn", { exact: true }).waitFor();
  return page;
};
const games = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.games));
const moves = async (page: Page): Promise<number[]> =>
  (await games(page))[0].pos.moves;
const start = async (page: Page, size: number) => {
  await page.evaluate((size) => {
    const id = "board" + size;
    localStorage.games = JSON.stringify([
      { id, mode: "local", updated: Date.now(), pos: { size, moves: [] } },
    ]);
    localStorage.current = id;
  }, size);
  await page.reload();
  await page.locator(".board").waitFor();
};

async function finger() {
  const page = await open({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  const cdp = await page.context().newCDPSession(page);
  const touch = async (
    type: "touchStart" | "touchMove" | "touchEnd",
    x?: number,
    y?: number,
  ) => {
    await cdp.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: x === undefined ? [] : [{ x, y: y! }],
    });
    // The board aims on the next frame, as it does under a real finger.
    await page.waitForTimeout(60);
  };
  for (const size of [9, 13, 19]) {
    await start(page, size);
    const grid = (await page.locator(".lines").boundingBox())!;
    const at = (x: number, y: number) =>
      [
        grid.x + (grid.width * x) / (size - 1),
        grid.y + (grid.height * y) / (size - 1),
      ] as const;
    // Land nearly half a line off, slide to the point meant, lift.
    await touch("touchStart", ...at(2, 2));
    await touch("touchMove", ...at(4, 4.8));
    await touch("touchMove", ...at(5.35, 6.35));
    assert.deepEqual(await moves(page), [], "Nothing plays before the lift");
    if (size === 19) await page.screenshot({ path: dir + "/aim-phone.png" });
    await touch("touchEnd");
    assert.deepEqual(await moves(page), [6 * size + 5]);
    // A plain tap on the wood outside the last line plays the corner. The
    // tight 19 × 19 grid marks it first and plays on the second tap.
    const before = (await moves(page)).length;
    await touch("touchStart", grid.x - 8, grid.y + grid.height + 8);
    await touch("touchEnd");
    if (size === 19) {
      assert.equal((await moves(page)).length, before, "First tap only marks");
      await page.screenshot({ path: dir + "/tap-again.png" });
      await touch("touchStart", grid.x - 8, grid.y + grid.height + 8);
      await touch("touchEnd");
    }
    assert.equal((await moves(page)).at(-1), (size - 1) * size);
    // A tap on a stone means that stone, not the free point beside it.
    for (const [x, y] of [
      [5, 6],
      [5.3, 6.3],
    ]) {
      await touch("touchStart", ...at(x, y));
      await touch("touchEnd");
      assert.equal(
        (await moves(page)).length,
        2,
        "A taken point is not a move",
      );
    }
    // Sliding off the board changes your mind.
    await touch("touchStart", ...at(0, 0));
    await touch("touchMove", 195, 790);
    await touch("touchEnd");
    assert.equal((await moves(page)).length, 2);
  }
  assert.equal(await page.evaluate(() => scrollY), 0);
  await page.context().close();
  console.log("PASS finger: slide to aim, corners and cancel on 9, 13 and 19");
}

async function trackpad() {
  const page = await open({ viewport: { width: 1280, height: 720 } });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  for (const [size, right] of [
    [9, "J"],
    [13, "N"],
    [19, "T"],
  ] as const) {
    await start(page, size);
    const board = (await page.locator(".board").boundingBox())!;
    for (const [x, y, name] of [
      [3, 3, "A" + size],
      [board.width - 3, 3, right + size],
      [3, board.height - 3, "A1"],
      [board.width - 3, board.height - 3, right + "1"],
    ] as const) {
      await page.mouse.move(board.x + x, board.y + y);
      assert(await button(name).locator(".ghost").isVisible(), name);
    }
  }
  // Resigning does not wait for Moku, and Black is the one who resigned.
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/api/moku/move", async (route) => {
    await held;
    await route.abort().catch(() => {});
  });
  await page.evaluate(() => {
    localStorage.games = JSON.stringify([
      {
        id: "solo",
        mode: "solo",
        updated: Date.now(),
        pos: { size: 13, moves: [] },
      },
    ]);
    localStorage.current = "solo";
  });
  await page.reload();
  await button("D4").click();
  await page.getByText("Move 1", { exact: true }).waitFor();
  await button("More").click();
  await button("Resign").click();
  await page.locator("dialog").getByRole("button", { name: "Resign" }).click();
  await page.getByText("White wins").first().waitFor();
  release();
  await page.unroute("**/api/moku/move");
  await page.screenshot({ path: dir + "/resigned.png" });
  // One tap to the next game, on the same size of board.
  await button("Rematch").click();
  await page.getByText("Move 0", { exact: true }).waitFor();
  const [next, last] = await games(page);
  assert.equal(next.pos.size, 13);
  assert.equal(last.resigned, 1);
  await button("K10").click();
  await page.getByText("Move 2", { exact: true }).waitFor();
  await page.context().close();
  console.log("PASS trackpad: corners, resign while Moku thinks, rematch");
}

async function rooms() {
  const page = await open({ viewport: { width: 1440, height: 900 } });
  await start(page, 19);
  for (const [width, height, least] of [
    [1440, 900, 660],
    [1280, 720, 520],
    [720, 800, 500],
    [640, 760, 460],
    [390, 844, 370],
    [360, 640, 340],
    [844, 390, 360],
    [667, 375, 290],
  ]) {
    await page.setViewportSize({ width, height });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(450);
      const box = (await page.locator(".board").boundingBox())!;
      const more = (await page
        .getByRole("button", { name: "More", exact: true })
        .boundingBox())!;
      assert(box.width >= least, `${width}×${height} board ${box.width}`);
      assert(box.x >= 0 && box.x + box.width <= width);
      assert(more.y + more.height <= height && more.x + more.width <= width);
      assert(
        await page.evaluate(
          () =>
            document.body.scrollWidth <= innerWidth &&
            document.documentElement.scrollHeight <= innerHeight,
        ),
        `${width}×${height} scrolls`,
      );
      await page.screenshot({
        path: `${dir}/play-${width}-${colorScheme}.png`,
      });
    }
  }
  await page.context().close();
  console.log("PASS the board fits eight screens in both themes");
}

try {
  await Promise.all([finger(), trackpad(), rooms()]);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

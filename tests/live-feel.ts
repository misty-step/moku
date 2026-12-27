// Run against a built Worker, with a fresh guest per viewport. Do not route
// requests through Playwright interception, which disables the HTTP cache.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, type Page } from "playwright";

const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const dir = process.env.MOKU_PROOF_DIR || "test-results/live-feel";
await mkdir(dir, { recursive: true });

async function load(page: Page) {
  const doc = await page.goto(url);
  assert(doc && doc.ok());
  assert.doesNotMatch(doc.headers()["cache-control"] ?? "", /immutable/);
  await page.getByRole("button", { name: "C7", exact: true }).waitFor();
  return page.evaluate(async () => {
    await document.fonts.ready;
    const [nav] = performance.getEntriesByType(
      "navigation",
    ) as PerformanceNavigationTiming[];
    const resources = performance.getEntriesByType(
      "resource",
    ) as PerformanceResourceTiming[];
    const assets = resources
      .filter((r) => new URL(r.name).pathname.startsWith("/assets/"))
      .map((r) => ({
        path: new URL(r.name).pathname,
        start: r.startTime,
        end: r.responseEnd,
        bytes: r.transferSize,
      }));
    return { ttfb: nav.responseStart, assets };
  });
}

const browser = await chromium.launch({ channel: "chrome" });
try {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    const phone = width === 390;
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: phone,
      isMobile: phone,
      userAgent: "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0",
      colorScheme: "light",
    });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const headers: Record<string, string> = {};
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith("/assets/"))
        headers[path] = r.headers()["cache-control"] ?? "";
    });
    const cold = await load(page);
    const warm = await load(page);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.waitForTimeout(350);
      await page.screenshot({
        path: dir + "/board-" + width + "-" + colorScheme + ".png",
      });
    }
    let navigations = 0;
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) navigations++;
    });
    // Watch the actual black stone, excluding the hover ghost. Start at
    // lift on touch and click on desktop, which commit the respective moves.
    await page.evaluate((touch) => {
      const board = document.querySelector(".board")!;
      const point = board.querySelector('[aria-label="C7"]')!;
      const y = scrollY;
      const start = board.getBoundingClientRect();
      const result = { feedbackMs: -1, scrollPx: 0, boardShiftPx: 0 };
      Object.assign(window, { moveTrace: result });
      board.addEventListener(
        touch ? "pointerup" : "click",
        async (e) => {
          do {
            await new Promise(requestAnimationFrame);
            const elapsed = performance.now() - e.timeStamp;
            if (
              result.feedbackMs < 0 &&
              point.querySelector(".stone.c1:not(.ghost)")
            )
              result.feedbackMs = elapsed;
            const box = board.getBoundingClientRect();
            result.scrollPx = Math.max(result.scrollPx, Math.abs(scrollY - y));
            result.boardShiftPx = Math.max(
              result.boardShiftPx,
              Math.abs(box.x - start.x),
              Math.abs(box.y - start.y),
            );
          } while (performance.now() - e.timeStamp < 5000);
        },
        { capture: true, once: true },
      );
    }, phone);
    const move = page.getByRole("button", { name: "C7", exact: true });
    if (phone) await move.tap();
    else await move.click();
    await page
      .getByRole("button", { name: "C7, Black", exact: true })
      .waitFor();
    await page.waitForTimeout(5100);
    const trace = await page.evaluate(
      () =>
        (
          window as Window & {
            moveTrace?: {
              feedbackMs: number;
              scrollPx: number;
              boardShiftPx: number;
            };
          }
        ).moveTrace,
    );
    await writeFile(
      dir + "/" + width + ".json",
      JSON.stringify({ cold, warm, headers, navigations, trace }, null, 2),
    );
    console.log(width, {
      cold: cold.ttfb,
      warm: warm.ttfb,
      navigations,
      trace,
    });
    assert.deepEqual(errors, []);
    assert(trace && trace.feedbackMs >= 0 && trace.feedbackMs < 100);
    assert.equal(navigations, 0);
    assert.equal(trace.scrollPx, 0);
    assert.equal(trace.boardShiftPx, 0);
    const paths = cold.assets.map((a) => a.path);
    assert.equal(
      new Set(paths).size,
      paths.length,
      "duplicate opening request",
    );
    assert(
      !paths.some((p) => p.endsWith(".json")),
      "puzzle bank loaded on Play",
    );
    const fonts = cold.assets.filter((a) => a.path.endsWith(".woff2"));
    const script = cold.assets.find(
      (a) => a.path.includes("/index-") && a.path.endsWith(".js"),
    );
    assert(
      script && fonts.length && fonts.every((a) => a.start < script.end),
      "fonts waited for JS",
    );
    for (const path of paths) {
      assert.match(headers[path], /max-age=31536000/);
      assert.match(headers[path], /immutable/);
      assert.equal(warm.assets.find((a) => a.path === path)?.bytes, 0, path);
    }
    await context.close();
  }
} finally {
  await browser.close();
}

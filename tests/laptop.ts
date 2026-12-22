// The same open read must survive a resize and a live system-theme change.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const browser = await chromium.launch({ channel: "chrome", headless: false });
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
try {
  const page = await browser.newPage({
    userAgent: "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0",
    viewport: { width: 1280, height: 844 },
  });
  await page.goto(process.env.MOKU_TEST_URL || "http://127.0.0.1:8787");
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("More");
  await click("Ask Moku for a hint");
  await page.locator(".hint-first").waitFor();
  await page
    .locator(".voice-state", { hasText: "Thinking" })
    .waitFor({ state: "hidden", timeout: 90000 });
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [1280, 844],
    [1024, 768],
    [1100, 760],
    [960, 720],
    [1180, 720],
    [1440, 900],
    [720, 800],
    [640, 760],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    const backgrounds = new Set();
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.mouse.move(0, 0);
      await page.waitForTimeout(540);
      const state = await page.evaluate(() => {
        const panel = document.querySelector(".insight")!;
        return {
          bg: getComputedStyle(document.documentElement).backgroundColor,
          board: document
            .querySelector(".board")!
            .getBoundingClientRect()
            .toJSON(),
          panel: document
            .querySelector(".insight")!
            .getBoundingClientRect()
            .toJSON(),
          dock: document
            .querySelector(".dock")!
            .getBoundingClientRect()
            .toJSON(),
          overflow: [
            document.documentElement.scrollWidth - innerWidth,
            document.body.scrollHeight - innerHeight,
            panel.scrollWidth - panel.clientWidth,
          ],
        };
      });
      backgrounds.add(state.bg);
      await page.screenshot({
        path: dir + "/read-" + width + "-" + colorScheme + ".png",
      });
      console.log(width, colorScheme, JSON.stringify(state));
      // On an upright phone the read is part of the page, which scrolls under
      // the board; everywhere else it fits. Nothing ever runs sideways.
      const phone = width < 640;
      const [across, down, inside] = state.overflow;
      assert(across <= 0 && inside <= 0 && (phone || down <= 0));
      assert(
        state.dock.bottom <= height &&
          state.panel.right <= width &&
          (phone || state.panel.bottom <= height),
      );
      if (phone)
        assert(
          await page
            .locator(".insight")
            .evaluate((e) => e.scrollHeight <= e.clientHeight + 1),
          "The phone panel hides part of itself",
        );
      assert(
        width < 640
          ? state.panel.top >= state.dock.bottom
          : state.board.right < state.panel.left,
      );
    }
    assert.equal(backgrounds.size, 2);
  }
} finally {
  await browser.close();
}

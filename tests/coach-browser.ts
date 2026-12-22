// Headed interaction timing under deterministic latency. Only the two request
// delays are fixtures; the complete engine/coach journey runs in browser.ts.
import { chromium } from "playwright";
import assert from "node:assert/strict";
const url = process.env.MOKU_TEST_URL;
const master = process.env.MOKU_MASTER_ACCESS_URL;
assert(url && master);
const browser = await chromium.launch({ channel: "chrome", headless: false });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
    userAgent: "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0",
  });
  if (process.env.MOKU_TEST_ENTRY) await page.goto(process.env.MOKU_TEST_ENTRY);
  await page.goto(master);
  const click = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" }).click();
  await page.getByRole("button", { name: /^Account: Signed in/ }).waitFor();
  const badge = page.locator(".voice-state");
  await click(/^Moku’s voice/);
  await page.getByRole("radio", { name: /^Every move/ }).click();
  await click("Close");
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  let moveDone!: () => void;
  const stone = new Promise<void>((r) => (moveDone = r));
  await page.route("**/api/moku/move", async (route) => {
    await stone;
    await route.continue();
  });
  await page.route("**/api/moku/explain", async (route) => {
    await wait;
    await route
      .fulfill({ json: { text: "Stale test result" } })
      .catch(() => {});
  });
  const requested = page.waitForRequest("**/api/moku/explain");
  await click("C7");
  await page.getByText("Move 1", { exact: true }).waitFor();
  await page.waitForTimeout(360);
  assert.equal(
    await badge.innerText(),
    "Quiet",
    "Engine movement must not signal a lesson",
  );
  moveDone();
  await requested;
  await page.waitForTimeout(80);
  assert.equal(await badge.innerText(), "Quiet", "Debounce fast answers");
  await page.locator(".voice-state", { hasText: "Thinking…" }).waitFor();
  await click("Undo");
  await page.getByText("Move 0", { exact: true }).waitFor();
  release();
  await page.waitForTimeout(400);
  assert.equal(await badge.innerText(), "Quiet");
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /Stale test result/,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "dark" });
  await click("More");
  await click("Ask Moku for a hint");
  assert.equal(
    await badge.innerText(),
    "Thinking…",
    "Explicit Ask has no debounce",
  );
  await click("Close Moku’s read");
  assert.equal(await badge.innerText(), "Quiet");
  console.log(
    "PASS headed Chrome: engine only, passive debounce, undo, stale answer, immediate Ask and close",
  );
} finally {
  await browser.close();
}

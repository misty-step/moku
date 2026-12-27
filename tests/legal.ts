import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const baseURL = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: false });
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({
    userAgent: "Mozilla/5.0 Chrome/151 Safari/537.36 MistyStep-QA/1.0",
      baseURL,
      viewport: { width, height: 844 },
      colorScheme: "light",
    });
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.screenshot({ path: dir + "/" + name + "-" + width + ".png" });
    };
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Legal" });
    assert.equal(await nav.count(), 0);
    await page.getByRole("button", { name: "Settings" }).click();
    await nav.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await shot("settings");
    const privacy = nav.getByText("Privacy Policy");
    await privacy.focus();
    await page.keyboard.press("Enter");
    await page.waitForURL("**/privacy");
    for (const theme of ["light", "dark"]) {
      for (const path of ["privacy", "terms"]) {
        await page.goto("/" + path);
        const title =
          path === "privacy" ? "Privacy Policy" : "Terms of Service";
        await page.getByRole("heading", { name: title }).waitFor();
        const select = page.getByLabel("Theme");
        if (path === "privacy") await select.selectOption(theme);
        assert.equal(await select.inputValue(), theme);
        assert.equal(
          await page.evaluate(
            () => getComputedStyle(document.documentElement).colorScheme,
          ),
          theme,
        );
        assert.equal(
          await page.locator('a[href="mailto:hello@mistystep.io"]').count(),
          1,
        );
        await shot(path + "-" + theme);
      }
    }
    await page.locator("footer").getByText("Privacy Policy").click();
    await page.waitForURL("**/privacy");
    await page.getByText("Back to Moku").click();
    await page.getByRole("button", { name: "Theme: Dark" }).waitFor();
    await page.getByRole("button", { name: "Learn", exact: true }).click();
    await nav.getByText("Terms of Service").click();
    await page.waitForURL("**/terms");
    console.log("Legal navigation and themes passed at", width);
    await page.close();
  }
} finally {
  await browser.close();
}

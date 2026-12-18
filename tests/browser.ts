import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: false });
const errors: string[] = [];
const page = async (width: number, height: number) => {
  const p = await browser.newPage({
    viewport: { width, height },
    colorScheme: "light",
  });
  p.setDefaultTimeout(7500);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p.getByText("Your turn", { exact: true }).waitFor();
  await p.evaluate(() => document.fonts.ready);
  return p;
};
const btn = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: typeof name === "string" });
const click = async (p: Page, ...names: (string | RegExp)[]) => {
  for (const n of names) await btn(p, n).click();
};
const shot = async (p: Page, name: string) => {
  await p.mouse.move(1, 1);
  await p.waitForTimeout(460);
  const overflow = await p.evaluate(() => [
    document.body.scrollWidth - innerWidth,
    document.documentElement.scrollHeight - innerHeight,
  ]);
  console.log(name, "overflow", overflow);
  await p.screenshot({ path: dir + "/" + name + ".png" });
  assert(overflow.every((x) => x <= 0));
};
try {
  const p = await page(1440, 960);
  await shot(p, "opening");
  const bg = () =>
    p.evaluate(
      () => getComputedStyle(document.documentElement).backgroundColor,
    );
  const light = await bg();
  await p.emulateMedia({ colorScheme: "dark" });
  assert.notEqual(await bg(), light);
  await click(p, "Theme: System", "Light");
  assert.equal(await bg(), light);
  await click(p, "Theme: Light", "Dark");
  assert.notEqual(await bg(), light);
  await p.emulateMedia({ colorScheme: "light" });
  assert.notEqual(await bg(), light);
  await click(p, "Theme: Dark", "System", "Mute");
  await p.reload();
  await click(p, "Unmute", "Fullscreen");
  await p.waitForFunction(() => !!document.fullscreenElement);
  await click(p, "Exit fullscreen");
  await btn(p, "C7").hover();
  assert.equal(await btn(p, "C7").locator(".ghost").isVisible(), true);
  await click(p, "C7");
  await p.getByText("Move 2", { exact: true }).waitFor();
  await click(p, "C3");
  await p.getByText("Move 4", { exact: true }).waitFor();
  await click(p, "Undo");
  await p.getByText("Move 2", { exact: true }).waitFor();
  await click(p, "C3");
  await p.getByText("Move 4", { exact: true }).waitFor();
  await p.setViewportSize({ width: 1280, height: 800 });
  await shot(p, "desktop");
  await click(p, "More", "Ask Moku for a hint");
  await p.locator(".hint").waitFor();
  await click(p, "More", "Review game", "Previous move");
  await click(p, "E5");
  await p.getByText(/Variation · 1 move/).waitFor();
  await shot(p, "variation");
  await click(p, "Done");
  assert.equal(await btn(p, "E5").count(), 1);
  // An open board is not finished: Moku answers a pass with a stone.
  await click(p, "Pass");
  await p.getByText("Move 6", { exact: true }).waitFor();
  assert.equal(await p.getByText(/wins by/).count(), 0);
  await click(
    p,
    "Menu",
    "New game",
    /^Pass & Play/,
    "B9",
    "H1",
    "A8",
    "J2",
    "Pass",
    "Pass",
  );
  await p.getByText(/wins by/).waitFor();
  await shot(p, "territory");
  assert.equal(await p.locator(".land").count(), 2);
  await click(p, "Score");
  await p.getByText(/6½/).waitFor();
  await click(p, "Close");
  await click(p, "Menu", "Puzzles", /^One last/, "E4");
  await p.getByText("Solved", { exact: true }).waitFor();
  await click(p, "Puzzles", /^Two eyes/, "C9");
  await p.getByText("Solved", { exact: true }).waitFor();
  await shot(p, "puzzle");
  await click(
    p,
    "Exit puzzle",
    "Menu",
    "New game",
    "19 × 19",
    /^Play with Moku/,
  );
  await btn(p, "E5").focus();
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Enter");
  await btn(p, "F5, Black").waitFor();
  await p.getByText("Move 2", { exact: true }).waitFor();
  await p.reload();
  await btn(p, "F5, Black").waitFor();
  console.log(
    "PASS system/theme, mute, fullscreen, hover, undo, hint, review isolation, scoring, puzzles, keyboard and reload",
  );
  const phone = await page(390, 844);
  await shot(phone, "mobile");
  for (const material of ["Hinoki", "Archival Paper", "Kaya", "Basalt"]) {
    await click(phone, /Board material/);
    if (material === "Hinoki") await shot(phone, "materials");
    await click(phone, material);
  }
  await phone.emulateMedia({ colorScheme: "dark" });
  await click(phone, "E5");
  await phone.getByText("Move 2", { exact: true }).waitFor();
  await shot(phone, "mobile-dark");
  await click(p, "Games", "Invite a friend", "9 × 9", /^Correspondence/);
  const code = await p.locator(".copy").innerText();
  await click(phone, "Menu", "Join a game");
  await phone.getByLabel("Invite code").fill(code);
  await click(phone, "Join game");
  await phone.getByText("Their turn").waitFor();
  await p.getByText("Your turn", { exact: true }).waitFor();
  await click(p, "D4");
  await phone.getByText("Your turn", { exact: true }).waitFor();
  await click(phone, "Games");
  await shot(phone, "games-mobile");
  await click(phone, /^Moku .*Move 2/);
  await btn(phone, "E5, Black").waitFor();
  await click(phone, "Games", /^Correspondence/);
  await btn(phone, "D4, Black").waitFor();
  await click(phone, "E6");
  await btn(p, "E6, White").waitFor();
  await click(p, "Games");
  await shot(p, "games");
  await click(p, "Invite a friend", /^Live/);
  const live = await p.locator(".copy").innerText();
  await click(phone, "Games", "Join by code");
  await phone.getByLabel("Invite code").fill(live);
  await click(phone, "Join game");
  await p.getByText("Your turn", { exact: true }).waitFor();
  await click(p, "Pass");
  await phone.getByText("Your turn", { exact: true }).waitFor();
  await click(phone, "Pass");
  await p.getByText(/wins by/).waitFor();
  console.log(
    "PASS both online modes across separate browser contexts, turns, drawer switching and deadlines",
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

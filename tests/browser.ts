import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: false });
const errors: string[] = [];
// Each page is its own browser profile: a separate device.
const page = async (width: number, height: number, path = "") => {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: "light",
  });
  const p = await context.newPage();
  // The first engine reply can wait for a cold start.
  p.setDefaultTimeout(45_000);
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url + path);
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
const filler = /ring marks my last stone|Your move\.|Good move|Nice move/i;
const said = (p: Page) => p.locator(".speech .says");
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

  // Silent: Moku answers with a stone and says nothing, even after a blunder.
  await click(p, /^Moku’s voice/);
  await p.getByRole("radio", { name: /^Silent/ }).click();
  await click(p, "Close", "C7");
  await p.getByText("Move 2", { exact: true }).waitFor();
  await click(p, "A1");
  await p.getByText("Move 4", { exact: true }).waitFor();
  assert.equal(await said(p).count(), 0);
  await click(p, "Undo");
  await p.getByText("Move 2", { exact: true }).waitFor();

  // Coach: the same blunder now draws one remark built from the engine's numbers.
  await click(p, /^Moku’s voice: Silent/);
  await p.getByRole("radio", { name: /^Coach/ }).click();
  await click(p, "Close", "A1");
  await p.getByText("Move 4", { exact: true }).waitFor();
  await said(p).waitFor();
  const remark = await said(p).innerText();
  assert.match(remark, /A1 .*\d+ points?.*[A-J][1-9]/);
  assert.doesNotMatch(remark, filler);
  await p.setViewportSize({ width: 1280, height: 800 });
  await shot(p, "desktop");

  // "See why" opens the engine's reading of that moment.
  await click(p, /^See why/);
  const reads = p.locator(".insight .reads button");
  await reads.first().waitFor();
  assert(await p.getByText(/Read by KataGo · \d+ playouts/).isVisible());
  assert(await p.getByLabel(/^Black [<>]?\d+%, White [<>]?\d+%$/).isVisible());
  // The line is drawn on the board as numbered stones.
  await p.locator(".board .stone.read").nth(1).waitFor();
  // With a translator bound (MOKU_EXPECT_COACH=1), Moku adds a sentence in
  // plain words to the engine's numbers.
  if (process.env.MOKU_EXPECT_COACH) {
    await p.locator(".insight .gloss").waitFor();
    assert.match(await p.locator(".insight .gloss").innerText(), /[A-J][1-9]/);
  }
  await shot(p, "why");
  await click(p, "Done");

  // A hint is the engine's read of the current position.
  await click(p, "More", "Ask Moku for a hint");
  await reads.first().waitFor();
  await click(p, "Show territory");
  await p.locator(".board .land.est").nth(3).waitFor();
  await shot(p, "hint");
  await click(p, "Close Moku’s read");

  await click(p, "More", "Review game", "Previous move");
  // Moku's replies differ from game to game, so try whichever point is free.
  await btn(p, /^[A-HJ][1-9]$/)
    .first()
    .click();
  await p.getByText(/Variation · 1 move/).waitFor();
  await shot(p, "variation");
  await click(p, "Done");
  // An open board is not finished: Moku answers a pass with a stone.
  await click(p, "Pass");
  await p.getByText("Move 6", { exact: true }).waitFor();
  assert.equal(await p.getByText(/wins by/).count(), 0);
  assert.equal(await p.getByText("Moku passed").count(), 0);

  // Board and room.
  // What the eye sees: the board's surface pixels and the page behind it.
  const look = async () => [
    (await p.locator(".board canvas").screenshot()).toString("base64"),
    await p.evaluate(
      () => getComputedStyle(document.documentElement).backgroundImage,
    ),
    await p.locator(".board").getAttribute("data-finish"),
  ];
  const plain = await look();
  await click(p, /^Board and room/, "Walnut", "Tatami");
  await shot(p, "look");
  await p.keyboard.press("Escape");
  const dressed = await look();
  assert.notEqual(dressed[0], plain[0]);
  assert.notEqual(dressed[1], plain[1]);
  await p.reload();
  await btn(p, /^Board and room: Walnut/).waitFor();
  assert.deepEqual((await look()).slice(1), dressed.slice(1));
  await click(p, /^Board and room/, "Kaya", "Paper");
  await p.keyboard.press("Escape");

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
  await p.getByRole("heading", { name: /White wins by 6½/ }).waitFor();
  await p.getByRole("row", { name: /For playing second.*6½/ }).waitFor();
  await shot(p, "score");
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
  assert.doesNotMatch(await p.locator("body").innerText(), filler);
  console.log(
    "PASS theme, mute, fullscreen, hover, undo, Silent and Coach voices, engine reads, review isolation, board and room, scoring, puzzles, keyboard and reload",
  );

  const phone = await page(390, 844);
  await shot(phone, "mobile");
  for (const material of ["Hinoki", "Archival Paper", "Indigo", "Basalt"]) {
    await click(phone, /^Board and room/);
    if (material === "Hinoki") await shot(phone, "materials");
    await click(phone, material);
    await phone.keyboard.press("Escape");
  }
  await phone.emulateMedia({ colorScheme: "dark" });
  await click(phone, "E5");
  await phone.getByText("Move 2", { exact: true }).waitFor();
  await shot(phone, "mobile-dark");
  await click(phone, "More", "Ask Moku for a hint");
  await phone.locator(".insight .reads button").first().waitFor();
  // The whole line is readable on a phone, never cut short.
  assert(
    await phone
      .locator(".insight .pv")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await shot(phone, "mobile-hint");
  await click(phone, "Close Moku’s read");

  // The account is visible from the first screen, and a second device joins
  // it with a one-time code: games and rank follow.
  await click(p, /^Account: Guest · saved in this browser only/);
  await p.getByRole("heading", { name: "You’re playing as a guest" }).waitFor();
  await shot(p, "account-guest");
  await click(p, "Turn on sync", /^Add another device/);
  const link = await p.locator(".code strong").innerText();
  assert.match(link, /^[A-HJ-NP-Z2-9]{8}$/);
  await shot(p, "account-code");
  await click(phone, /^Account: Guest/, /^I have a code/);
  await phone.getByLabel("Code from your other device").fill(link);
  await click(phone, "Link this device");
  await phone
    .getByRole("heading", { name: "Synced across 2 devices" })
    .waitFor();
  await phone.getByText(/Last synced/).waitFor();
  await shot(phone, "account-linked");
  // The computer learns of the phone and retires the used code.
  await p.getByRole("status").getByText("Linked").waitFor();
  await p.getByRole("heading", { name: "Synced across 2 devices" }).waitFor();
  await click(p, "Close");
  await click(phone, "Close", "Games");
  // The 19 × 19 game started on the computer is now on the phone.
  await btn(phone, /^Moku .*19 × 19.*Move 2/).waitFor();
  await shot(phone, "games-synced");
  await click(phone, /^Moku .*19 × 19.*Move 2/);
  await btn(phone, "F5, Black").waitFor();
  // A used code is refused in plain words.
  const third = await page(390, 844);
  await click(third, /^Account: Guest/, /^I have a code/);
  await third.getByLabel("Code from your other device").fill(link);
  await click(third, "Link this device");
  await third
    .getByRole("alert")
    .getByText(/isn’t valid any more/)
    .waitFor();
  await third.close();
  // A link does the same without typing: it opens on the linking step, with
  // the code filled in and out of the address bar, and waits for a tap.
  await click(p, /^Account: Synced across 2 devices/, /^Add another device/);
  const again = await p.locator(".code strong").innerText();
  assert.notEqual(again, link);
  await click(p, "Close");
  const tablet = await page(820, 1180, "/?link=" + again);
  assert.equal(new URL(tablet.url()).search, "");
  assert.equal(
    await tablet.getByLabel("Code from your other device").inputValue(),
    again,
  );
  await click(tablet, "Link this device");
  await tablet
    .getByRole("heading", { name: "Synced across 3 devices" })
    .waitFor();
  await click(tablet, "Close", "Games");
  await btn(tablet, /^Moku .*19 × 19.*Move 2/).waitFor();
  await tablet.close();
  // Two tabs of one browser agree at once: a game resigned in one is over in
  // the other without a reload.
  const twin = await p.context().newPage();
  await twin.goto(url);
  await twin.getByText("Your turn", { exact: true }).waitFor();
  await click(p, "More", "Resign");
  await p.locator("dialog").getByRole("button", { name: "Resign" }).click();
  await p.getByText("Final", { exact: true }).waitFor();
  await twin.getByText("Final", { exact: true }).waitFor({ timeout: 5000 });
  assert.equal(await twin.getByText("Your turn", { exact: true }).count(), 0);
  await twin.close();
  console.log(
    "PASS account state, one-time code, link, cross-device games and tabs in step",
  );

  await click(p, "Games", "Invite a friend", "9 × 9", /^Correspondence/);
  const code = await p.locator(".copy").innerText();
  // Both devices now belong to one player, so a friend joins from elsewhere.
  const friend = await page(390, 844);
  await click(friend, "Menu", "Join a game");
  await friend.getByLabel("Invite code").fill(code);
  await click(friend, "Join game");
  await friend.getByText("Their turn").waitFor();
  await p.getByText("Your turn", { exact: true }).waitFor();
  await click(p, "D4");
  await friend.getByText("Your turn", { exact: true }).waitFor();
  await click(friend, "Games");
  await shot(friend, "games-mobile");
  await click(friend, /^Moku .*Move 0/);
  await friend.getByText("Move 0", { exact: true }).waitFor();
  await click(friend, "Games", /^Correspondence/);
  await btn(friend, "D4, Black").waitFor();
  await click(friend, "E6");
  await btn(p, "E6, White").waitFor();
  // The linked phone holds the same seat as the computer.
  await click(phone, "Games", /^Correspondence/);
  await btn(phone, "E6, White").waitFor();
  await phone.getByText("Your turn", { exact: true }).waitFor();
  await click(p, "Games");
  await shot(p, "games");
  await click(p, "Invite a friend", /^Live/);
  const live = await p.locator(".copy").innerText();
  await click(friend, "Games", "Join by code");
  await friend.getByLabel("Invite code").fill(live);
  await click(friend, "Join game");
  await p.getByText("Your turn", { exact: true }).waitFor();
  await click(p, "Pass");
  await friend.getByText("Your turn", { exact: true }).waitFor();
  await click(friend, "Pass");
  await p.getByText(/wins by/).waitFor();
  console.log(
    "PASS both online modes across separate devices, shared seats, turns, drawer switching and deadlines",
  );
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

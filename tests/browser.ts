import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { mailbox } from "./inbox";

const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const entry = process.env.MOKU_TEST_ENTRY;
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: false });
const userAgent = "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0";
const errors: string[] = [];
// Each page is its own browser profile: a separate device.
const page = async (width: number, height: number, path = "") => {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: "light",
    userAgent,
  });
  const p = await context.newPage();
  // The first engine reply can wait for a cold start.
  p.setDefaultTimeout(45_000);
  p.on("pageerror", (e) => errors.push(e.message));
  if (entry) await p.goto(entry);
  await p.goto(url + path);
  await p.getByText("Your turn", { exact: true }).waitFor();
  await p.evaluate(() => document.fonts.ready);
  return p;
};
const btn = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: typeof name === "string" });
const click = async (p: Page, ...names: (string | RegExp)[]) => {
  for (const n of names) {
    await btn(p, n).click();
    // Narrow screens ask for a second tap before passing.
    if (n === "Pass" && p.viewportSize()!.width < 640)
      await btn(p, "Confirm").click();
  }
};
/** `long`: a list that may run down the page, though never across it. */
const shot = async (p: Page, name: string, long = false) => {
  await p.mouse.move(1, 1);
  await p.waitForTimeout(460);
  const overflow = await p.evaluate(() => [
    document.body.scrollWidth - innerWidth,
    document.documentElement.scrollHeight - innerHeight,
  ]);
  console.log(name, "overflow", overflow);
  await p.screenshot({
    path: dir + "/" + name + ".png",
    maskColor: "#635f58",
    mask: [p.locator(".code.key code")],
  });
  assert(overflow[0] <= 0 && (long || overflow[1] <= 0));
};
async function checkActions(p: Page) {
  const toggle = btn(p, "Board coordinates");
  assert.equal(await toggle.innerText(), "A1");
  const box = await toggle.boundingBox();
  assert(box && box.width === 44 && box.height === 44);
  const border = (name: string) =>
    btn(p, name).evaluate((b) => getComputedStyle(b).borderWidth);
  assert.equal(await border("Pass"), await border("Undo"));
}

const filler = /ring marks my last stone|Your move\.|Good move|Nice move/i;
const said = (p: Page) => p.locator(".speech .says");
try {
  const p = await page(1440, 960);
  await shot(p, "opening");
  assert.equal(await p.locator(".byline .rank-badge").innerText(), "24k");
  assert.equal(await p.locator(".voice-state").innerText(), "Quiet");
  const board = p.locator(".board");
  const fixed = await board.boundingBox();
  for (const name of ["Games", "Settings"]) {
    await click(p, name);
    await shot(p, name.toLowerCase());
    assert.deepEqual(await board.boundingBox(), fixed);
    await p.keyboard.press("Escape");
  }
  await click(p, "Games", "Settings");
  await p.getByRole("dialog", { name: "Settings" }).waitFor();
  const matte = btn(p, /^Matte stones/);
  await matte.hover();
  const stoneCard = await matte.boundingBox();
  const room = await p.getByRole("heading", { name: "Room" }).boundingBox();
  assert(stoneCard && room && stoneCard.y + stoneCard.height + 8 <= room.y);
  assert(
    await matte.evaluate((card) => {
      const r = card.getBoundingClientRect();
      return [...card.children].every((child) => {
        const c = child.getBoundingClientRect();
        return c.top >= r.top + 4 && c.bottom <= r.bottom - 4;
      });
    }),
    "Stone preview and label should sit inside the hover fill",
  );
  assert.deepEqual(await board.boundingBox(), fixed);
  await click(p, "Games");
  await p.getByRole("dialog", { name: "Games" }).waitFor();
  await click(p, "Close");
  const coordinates = btn(p, "Board coordinates");
  await checkActions(p);
  assert.equal(await coordinates.getAttribute("aria-pressed"), "true");
  assert.equal(await btn(p, "Pass").locator("svg").count(), 1);
  await coordinates.click();
  assert.equal(await coordinates.getAttribute("aria-pressed"), "false");
  assert.equal(await board.locator(".coords").count(), 0);
  await p.reload();
  await click(p, "Board coordinates");
  assert.equal(await board.locator(".coords b").count(), 36);
  assert.deepEqual(await board.boundingBox(), fixed);
  await click(p, "Learn");
  const learnAnchors = async () =>
    p.evaluate(() => {
      const out: Record<string, number[]> = {};
      for (const [k, sel] of [
        ["h1", ".study h1"],
        ["contents", ".contents"],
        ["board", ".chapter-board"],
        ["footer", ".chapter footer"],
      ]) {
        const r = document.querySelector(sel)!.getBoundingClientRect();
        out[k] = [
          Math.round(r.x),
          Math.round(r.y),
          Math.round(r.width),
          Math.round(r.height),
        ];
      }
      return out;
    });
  const ch1 = await learnAnchors();
  await click(p, "Next");
  await p.getByRole("heading", { name: "Room to breathe" }).waitFor();
  const ch2 = await learnAnchors();
  assert.deepEqual(
    ch2,
    ch1,
    "Learn header, contents, board, and controls must not shift between chapters",
  );
  await p.reload();
  await p.getByRole("heading", { name: "Room to breathe" }).waitFor();
  await shot(p, "learn");
  for (let i = 2; i < 6; i++) {
    await click(p, "Next");
    assert.deepEqual(
      await learnAnchors(),
      ch1,
      `Desktop Learn shifted on chapter ${i + 1}`,
    );
  }
  await click(p, "Puzzles");
  await p.reload();
  await p.locator(".puzzle-card").first().waitFor();
  await shot(p, "puzzles", true);
  await click(p, "Play");
  await click(p, /^Board and room/, "Manaburn");
  assert.equal(await btn(p, "Bamboo").count(), 0);
  assert.equal(
    await p
      .getByRole("group", { name: "Board", exact: true })
      .getByRole("button")
      .count(),
    8,
  );
  assert.equal(
    await p
      .getByRole("group", { name: "Stones", exact: true })
      .getByRole("button")
      .count(),
    3,
  );
  await click(p, "Manaburn board", /^Manaburn stones/);
  await p.keyboard.press("Escape");
  await p.locator(".manaburn-room canvas").waitFor();
  await shot(p, "manaburn");
  await p.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await p.waitForTimeout(500);
  const field = () =>
    p.screenshot({ clip: { x: 100, y: 120, width: 150, height: 360 } });
  const still = await field();
  await p.mouse.move(160, 280);
  await p.waitForTimeout(400);
  assert(still.equals(await field()), "Reduced motion should freeze Manaburn");
  await p.emulateMedia({
    colorScheme: "light",
    reducedMotion: "no-preference",
  });
  await click(p, /^Board and room/, "Kaya", /^Classic stones/, "Paper");
  await p.keyboard.press("Escape");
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
  assert.equal(await p.locator(".voice-state").innerText(), "Silent");
  await click(p, "Undo");
  await p.getByText("Move 2", { exact: true }).waitFor();

  const paid = process.env.MOKU_MASTER_ACCESS_URL;
  assert(paid, "Provide a temporary Master account URL on the preview");
  await p.goto(paid);
  await btn(p, /^Account: Signed in/).waitFor();
  // Every move: the same blunder now draws a word from the coach, which read the
  // position through KataGo and names the points it is talking about.
  await click(p, /^Moku’s voice: Silent/);
  await p.getByRole("radio", { name: /^Every move/ }).click();
  await click(p, "Close", "A1");
  await p.getByText("Move 4", { exact: true }).waitFor();
  await said(p).waitFor({ timeout: 90_000 });
  const remark = await said(p).innerText();
  assert.equal(await p.locator(".voice-state").innerText(), "Coaching");
  assert.match(remark, /\bA1\b/);
  assert.match(remark, /\b[B-HJ][1-9]\b/);
  assert.doesNotMatch(remark, filler);
  await p.setViewportSize({ width: 1280, height: 800 });
  await shot(p, "desktop");

  // "See why" opens the engine's reading of that moment.
  await click(p, /^See why/);
  const reads = p.locator(".insight .reads button");
  await reads.first().waitFor();
  assert(await p.getByText(/KataGo tried \d+ continuations/).isVisible());
  assert.doesNotMatch(await p.locator(".insight").innerText(), /%/);
  // The line plays back interactively as numbered Black/White stones with step controls.
  await p.locator(".board .stone.read").nth(1).waitFor();
  await p.getByRole("button", { name: "Previous variation move" }).click();
  await p.getByRole("button", { name: "Next variation move" }).click();
  // The coach's words sit under the engine's numbers, and are the same words.
  await p.locator(".insight .gloss:not(.waiting)").waitFor({ timeout: 90_000 });
  assert.equal(await p.locator(".insight .gloss").innerText(), remark);
  await shot(p, "why");
  await p.locator(".insight summary").click();
  assert(await p.locator(".insight details p").first().isVisible());
  assert(await p.getByLabel(/^Black [<>]?\d+%, White [<>]?\d+%$/).isVisible());
  await click(p, "Done");

  // A hint is the engine's read of the current position.
  await click(p, "More", "Ask Moku for a hint");
  await p.locator(".insight .hint-first").waitFor();
  await click(p, "Show territory");
  await p.locator(".board .land.est").nth(3).waitFor();
  await shot(p, "hint");
  await p.locator(".game-review button").click();
  await p.locator(".voice-state", { hasText: "Thinking…" }).waitFor();
  await p.locator(".game-review .gloss").waitFor({ timeout: 95000 });
  await shot(p, "synthesis");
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
    "Games",
    "New game",
    /^Pass & Play/,
    "B9",
    "H1",
    "A8",
    "J2",
    "Pass",
    "Pass",
    "Accept score",
  );
  await p.getByText(/wins by/).waitFor();
  await shot(p, "territory");
  const newGame = p.locator(".across button.primary");
  assert.equal(await newGame.innerText(), "New game");
  await click(p, "New game", "Close");
  assert.equal(await p.locator(".land").count(), 2);
  await click(p, "Score");
  await p.getByRole("heading", { name: /White wins by 6½/ }).waitFor();
  await p.getByRole("row", { name: /For playing second.*6½/ }).waitFor();
  await shot(p, "score");
  assert.equal(
    await p.locator("dialog button.primary").innerText(),
    "New game",
  );
  await p.getByRole("dialog").getByRole("button", { name: "Review" }).click();
  await click(p, "Previous move");
  assert.equal(await newGame.innerText(), "New game");
  await click(p, "New game", "Close", "Done");
  // Compare puzzle and regular boards at the same viewport.
  await p.setViewportSize({ width: 1440, height: 960 });
  await click(p, "Learn");
  await p.locator(".contents button").nth(1).click();
  await click(p, "Try it on the board");
  const puzzleBox = await p.locator(".board").boundingBox();
  assert(
    puzzleBox && fixed && puzzleBox.width >= fixed.width,
    `Puzzle board (${puzzleBox?.width}px) should not be smaller than regular board (${fixed?.width}px)`,
  );
  await click(p, "E4");
  await p.getByRole("status").getByText("Solved", { exact: true }).waitFor();
  await shot(p, "puzzle");
  await p.getByRole("button", { name: "Back to the lesson" }).first().click();
  await click(p, "Games");
  // A finished board also offers New game behind the Games drawer.
  await p.getByRole("dialog").getByRole("button", { name: "New game" }).click();
  await click(p, "19 × 19", /^Play with Moku/);
  await btn(p, "E5").focus();
  await p.keyboard.press("ArrowRight");
  await p.keyboard.press("Enter");
  await btn(p, "F5, Black").waitFor();
  await p.getByText("Move 2", { exact: true }).waitFor();
  await p.reload();
  await btn(p, "F5, Black").waitFor();
  assert.doesNotMatch(await p.locator("body").innerText(), filler);
  console.log(
    "PASS theme, mute, fullscreen, hover, undo, Silent and Every move voices, the coach's words, engine reads, review isolation, board and room, scoring, puzzles, keyboard and reload",
  );

  await click(p, /^Account: Signed in/, /^Sign out/);
  await p.getByRole("heading", { name: "You’re playing as a guest" }).waitFor();
  await click(p, "Close");
  const phone = await page(390, 844);
  await checkActions(phone);
  await shot(phone, "mobile");
  await click(phone, "Learn");
  const phoneLearnAnchors = async () =>
    phone.evaluate(() => {
      const out: Record<string, number[]> = {};
      for (const [k, sel] of [
        ["h1", ".study h1"],
        ["contents", ".contents"],
        ["board", ".chapter-board"],
        ["footer", ".chapter footer"],
      ]) {
        const r = document.querySelector(sel)!.getBoundingClientRect();
        out[k] = [
          Math.round(r.x),
          Math.round(r.y),
          Math.round(r.width),
          Math.round(r.height),
        ];
      }
      out["scroll"] = [
        document.body.scrollWidth,
        document.documentElement.scrollHeight,
      ];
      return out;
    });
  const pch1 = await phoneLearnAnchors();
  for (let i = 1; i < 6; i++) {
    await click(phone, "Next");
    assert.deepEqual(
      await phoneLearnAnchors(),
      pch1,
      `Mobile Learn shifted on chapter ${i + 1}`,
    );
  }
  await click(phone, "Play");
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
  await phone.locator(".insight .hint-first").waitFor();
  // The whole line is readable on a phone, never cut short.
  assert(
    await phone
      .locator(".insight .pv")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await shot(phone, "mobile-hint", true);
  await click(phone, "Close Moku’s read");

  // The account is visible from the first screen. A guest signs in with a
  // link sent by email and keeps the games already in the browser.
  const inbox = await mailbox();
  const signIn = async (who: Page) => {
    await click(who, /^Account: Guest/);
    await who.getByLabel("Email").fill(inbox.address);
    await click(who, "Email me a sign-in link");
    await who.getByRole("status").getByText("Check your email").waitFor();
    const link = await inbox.link();
    await who.goto(link);
    await who.getByRole("heading", { name: "Signed in" }).waitFor();
    return link;
  };
  await click(p, /^Account: Guest · saved in this browser only/);
  await p.getByRole("heading", { name: "You’re playing as a guest" }).waitFor();
  await shot(p, "account-guest");
  await click(p, "Close");
  const used = await signIn(p);
  assert.equal(new URL(p.url()).search, "");
  await p.getByText(inbox.address).waitFor();
  await p.getByText(/Last synced/).waitFor();
  await shot(p, "account-signed-in");
  await click(p, "Close");
  // Signed-in chrome omits redundant "Signed in" caption under profile icon,
  // and Games leads directly with boards without the sign-in banner bloat.
  assert.equal(await p.locator("header .account").innerText(), "");
  await click(p, "Games");
  assert.equal(
    await p
      .locator("dialog")
      .getByText(/Your games follow you/i)
      .count(),
    0,
  );
  await click(p, "Close");
  // This account must not inherit the previous Master's games, even on
  // the same browser. Start a game of its own to follow to the phone.
  await click(p, "Games");
  assert.equal(await btn(p, /^Moku .*19 × 19.*Move 2/).count(), 0);
  await p.getByRole("dialog").getByRole("button", { name: "New game" }).click();
  await click(p, "19 × 19", /^Play with Moku/, "F5");
  await p.getByText("Move 2", { exact: true }).waitFor();
  // The same address on a phone finds the same games.
  await signIn(phone);
  await shot(phone, "account-phone");
  await click(phone, "Close", "Games");
  assert.equal(
    await phone
      .locator("dialog")
      .getByText(/Your games follow you/i)
      .count(),
    0,
  );
  // The 19 × 19 game started on the computer is now on the phone.
  await btn(phone, /^Moku .*19 × 19.*Move 2/).waitFor();
  await shot(phone, "games-synced");
  await click(phone, /^Moku .*19 × 19.*Move 2/);
  await btn(phone, "F5, Black").waitFor();
  // A used link is refused in plain words.
  const third = await page(
    390,
    844,
    new URL(used).pathname + new URL(used).search,
  );
  await third
    .getByRole("alert")
    .getByText(/expired or was already used/)
    .waitFor();
  await third
    .getByRole("heading", { name: "You’re playing as a guest" })
    .waitFor();
  await third.close();

  // A passkey, on a device that has one: added once signed in, then enough
  // on its own to sign in again.
  const cdp = await p.context().newCDPSession(p);
  await cdp.send("WebAuthn.enable");
  await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await click(p, /^Account: Signed in/, /^Add a passkey/);
  await p.getByRole("status").getByText("Passkey added.").waitFor();
  await click(p, /^Sign out/);
  await p.getByRole("heading", { name: "You’re playing as a guest" }).waitFor();
  // Signed out, the games are still in this browser.
  await click(p, "Close", "Games");
  await btn(p, /^Moku .*19 × 19.*Move 2/).waitFor();
  await click(p, "Close", /^Account: Guest/, /^Sign in with a passkey/);
  await p.getByRole("heading", { name: "Signed in" }).waitFor();
  await p.getByText(inbox.address).waitFor();

  // An account made with a passkey and nothing else: no email, the guest's
  // game comes along, and the passkey alone signs back in.
  const lone = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent,
  });
  const q = await lone.newPage();
  await q.goto(entry || url);
  await q.getByText("Your turn", { exact: true }).waitFor();
  await click(q, "E5");
  await q.getByText("Move 2", { exact: true }).waitFor();
  const device = await lone.newCDPSession(q);
  await device.send("WebAuthn.enable");
  await device.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await click(q, /^Account: Guest/, /^Create an account with a passkey/);
  await q.getByRole("heading", { name: "Signed in" }).waitFor();
  await q.getByText(/^With a passkey\./).waitFor();
  // What the app itself is told about this browser's account.
  const account = async () =>
    (await q.evaluate(() =>
      fetch("/api/me", {
        headers: {
          authorization: "Bearer " + localStorage.getItem("moku-seat"),
        },
      }).then((r) => r.json()),
    )) as any;
  for (let i = 0; i < 20 && !(await account()).games?.length; i++)
    await q.waitForTimeout(500);
  const own = await account();
  assert.equal(own.user.email, null);
  assert.equal(own.user.passkeys, 1);
  assert.equal(own.games.length, 1);
  await shot(q, "account-passkey");
  await click(q, /^Sign out/);
  await q.getByRole("heading", { name: "You’re playing as a guest" }).waitFor();
  await click(q, /^Sign in with a passkey/);
  await q.getByRole("heading", { name: "Signed in" }).waitFor();
  assert.equal((await account()).games.length, 1);
  await lone.close();

  // A personal API key: made with a name and scopes, shown once, usable by an
  // agent at once, and dead the moment it is revoked.
  await click(p, /^Personal API keys/);
  await p.getByLabel("Name").fill("Study agent");
  await p.getByLabel("KataGo analysis of your games").uncheck();
  await click(p, "Create key");
  await p.getByText("Copy this key now").waitFor();
  const key = await p.locator(".code.key code").innerText();
  assert(/^moku_\w{40,}$/.test(key));
  await shot(p, "api-key");
  const transport = entry
    ? (await p.context().cookies(url))
        .filter((c) => c.name === "_port_auth")
        .map((c) => c.name + "=" + c.value)
        .join("; ")
    : "";
  const agent = (path: string) =>
    fetch(url + "/api/v1" + path, {
      headers: { authorization: "Bearer " + key, cookie: transport },
    });
  const me = (await (await agent("/me")).json()) as any;
  assert.equal(me.email, inbox.address);
  const history = (await (await agent("/games")).json()) as any;
  assert(history.total >= 3);
  const big = history.games.find((x: any) => x.board_size === 19);
  assert.equal(new URL(big.url).origin, new URL(url).origin);
  const one = (await (
    await fetch(big.url, {
      headers: { authorization: "Bearer " + key, cookie: transport },
    })
  ).json()) as any;
  assert.equal(one.moves[0].point, "F5");
  assert.match(one.sgf, /SZ\[19\].*;B\[fo\]/);
  assert.equal(typeof one.analysis, "string");
  // Leaving and returning never shows the key again.
  await click(p, "Back", /^Personal API keys/);
  await p.getByText(/moku_\w…/).waitFor();
  assert.equal(await p.getByText(key).count(), 0);
  await click(p, "Revoke Study agent");
  await p.getByText("No keys yet.").waitFor();
  assert.equal((await agent("/me")).status, 401);
  await click(p, "Close");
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
    "PASS guest to account by emailed link, games on a second device, passkey, an account from a passkey alone, personal API key and tabs in step",
  );

  await click(p, "Games", "Play a friend", "9 × 9", /^Correspondence/);
  const code = await p.locator(".share-code b").innerText();
  // Both devices now belong to one player, so a friend joins from elsewhere.
  const friend = await page(390, 844);
  await click(friend, "Games", "Join by code");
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
  // The phone, signed in as the same player, holds the same seat.
  await click(phone, "Games", /^Correspondence/);
  await btn(phone, "E6, White").waitFor();
  await phone.getByText("Your turn", { exact: true }).waitFor();
  await click(p, "Games");
  await shot(p, "games");
  await click(p, "Play a friend", /^Live/);
  const live = await p.locator(".share-code b").innerText();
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

// npm run build && npx tsx tests/position-browser.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import { preview } from "vite";
import { pointIndex } from "../src/geometry";
import { play, replay } from "../src/go";
import { positionPrefix, positionToken } from "../src/positionLink";
import type { Position } from "../src/types";

const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true });
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const base = server.resolvedUrls!.local[0];
const errors: string[] = [];
const at = (name: string) => pointIndex(name, 9)!;
const moves = "D5 F6 E6 G5 E4 F4 H9 J9 A1 E5".split(" ").map(at);
const before = replay(9, moves);
const best = at("F5");
const played = at("C3");
const game = {
  id: "private-id",
  mode: "solo",
  updated: 123456,
  pos: { size: 9, moves: [...moves, played, best, -1, -1] },
  moments: [{ ply: moves.length, best, loss: 8, drop: 0.21 }],
};
const btn = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: typeof name === "string" });
async function board(page: Page, pos: Position, index = 0) {
  const b = page.locator(".board").nth(index);
  await b.waitFor();
  assert.deepEqual(
    await b
      .locator(".intersection")
      .evaluateAll((els) =>
        els.map((el) =>
          el.querySelector(".stone.c1:not(.ghost)")
            ? 1
            : el.querySelector(".stone.c2:not(.ghost)")
              ? 2
              : 0,
        ),
      ),
    pos.board,
  );
  assert.equal(
    await b
      .locator(".atari,.atari-own,.atari-opponent,.mark-point,.hint")
      .count(),
    0,
  );
}
async function check(width: number, height: number, scheme: "light" | "dark") {
  const id = width + "-" + scheme;
  const touch = width < 500 || height < 500;
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0",
    viewport: { width, height },
    colorScheme: scheme,
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: "reduce",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const calls: string[] = [];
  await context.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    calls.push(path);
    if (path === "/api/moku/ask") {
      const line = {
        move: best,
        pv: [best],
        visits: 32,
        winrate: 0.6,
        score: 2,
      };
      return route.fulfill({
        json: {
          ...line,
          lines: [line],
          game: { move: played, winrate: 0.39, score: -6 },
        },
      });
    }
    return route.fulfill({
      json:
        path === "/api/me"
          ? { user: null, coach: false, games: [] }
          : { ready: true },
    });
  });
  const open = async () => {
    const p = await context.newPage();
    p.setDefaultTimeout(5000);
    p.on("pageerror", (e) => errors.push(id + " " + e.message));
    p.on("console", (m) => {
      if (m.type() === "error") errors.push(id + " " + m.text());
    });
    return p;
  };
  async function shot(p: Page, name: string) {
    await p.evaluate(() => document.fonts.ready);
    const issues = await p.evaluate(() => {
      const problems: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth)
        problems.push("overflow");
      if (
        document.querySelector(".challenge") &&
        document.documentElement.scrollHeight > innerHeight
      )
        problems.push("vertical scroll");
      for (const el of document.querySelectorAll<HTMLElement>(
        ".challenge button:not(.intersection),.table:has(.scrubber) button:not(.intersection),.scrubber input,.share-link",
      )) {
        const r = el.getBoundingClientRect();
        if (!r.width) continue;
        if (r.width < 44 || r.height < 44 || r.x < 0 || r.right > innerWidth)
          problems.push(el.outerHTML.slice(0, 90) + JSON.stringify(r));
      }
      return problems;
    });
    await p.screenshot({ path: dir + "/position-" + id + "-" + name + ".png" });
    assert.deepEqual(issues, [], id + " " + name);
    assert.deepEqual(errors, []);
  }
  const sender = await open();
  await sender.addInitScript((game) => {
    localStorage.games = JSON.stringify([game]);
    localStorage.current = game.id;
    localStorage.beginnerCues = "on";
    if (matchMedia("(prefers-color-scheme: dark)").matches) {
      localStorage.finish = "Manaburn";
      localStorage.stones = "manaburn";
    }
    Object.defineProperty(navigator, "share", {
      value: undefined,
      configurable: true,
    });
  }, game);
  await sender.goto(base + "?unrelated=private#play");
  await btn(sender, "Review").click();
  await board(sender, before);
  await shot(sender, "review");
  const share = btn(sender, "Share this position");
  await share.click();
  await sender.getByText("Link copied", { exact: true }).waitFor();
  const url = await sender.evaluate(() => navigator.clipboard.readText());
  assert.equal(
    url,
    base + positionPrefix + positionToken(before, played, best),
  );
  assert(url.length < 200);
  const original = await sender.evaluate(() => localStorage.games);
  await btn(sender, "Latest move").click();
  assert.equal(await share.count(), 0);
  await btn(sender, "Previous move").click();
  await sender.evaluate(
    'Object.defineProperty(navigator, "share", {value: ({url}) => document.title = url})',
  );
  await share.click();
  assert.equal(
    await sender.title(),
    base +
      positionPrefix +
      positionToken(replay(9, game.pos.moves.slice(0, -1)), -1),
  );
  if (width === 390 || width === 844 || width === 1440) {
    await btn(sender, "Done").click();
    await btn(sender, "Score").click();
    await btn(sender, /Move 11 · C3/).click();
    await sender.locator(".variation-player").waitFor();
    await shot(sender, "moment");
    const box = (await share.boundingBox())!;
    assert(box.y >= 0 && box.y + box.height <= height && box.height >= 44);
    await btn(sender, "Previous move").click({ trial: true });
    await share.click();
    assert.equal(await sender.title(), url);
    await sender.evaluate(
      'Object.defineProperty(navigator, "share", {value: undefined}); Object.defineProperty(navigator,"clipboard",{value:undefined})',
    );
    await share.click();
    const input = sender.getByLabel("Position link");
    assert.equal(await input.inputValue(), url);
    assert((await input.boundingBox())!.height >= 44);
  }
  await sender.close();

  const p = await open();
  calls.length = 0;
  await p.goto(url);
  await board(p, before);
  await p.getByRole("heading", { name: "Black to play" }).waitFor();
  assert.doesNotMatch(
    await p.locator("body").innerText(),
    /C3|F5|KataGo|Game move/,
  );
  await shot(p, "attempt");
  async function choose(i: number) {
    const el = p.locator('[data-at="' + i + '"]');
    if (touch) {
      await el.tap({ force: true });
      if (await p.locator(".tap-again").count()) await el.tap({ force: true });
    } else await el.click({ force: true });
  }
  await choose(at("E5"));
  assert.equal(await p.locator(".branches").count(), 0);
  await choose(best);
  await board(p, play(before, best)!);
  await board(p, play(before, played)!, 1);
  const boxes = await p
    .locator(".board")
    .evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
  assert(boxes[0].right < boxes[1].left && boxes[0].top === boxes[1].top);
  await shot(p, "comparison");
  await btn(p, /Compare with KataGo/).click();
  await board(p, play(before, best)!, 1);
  await btn(p, "Try again").click();
  await btn(p, "Pass").click();
  await board(p, before);
  assert.match(await p.locator("figcaption").first().innerText(), /Pass/);
  await p.reload();
  await board(p, before);
  await choose(played);
  await p.getByText("You both played C3").waitFor();
  assert.equal(await p.evaluate(() => localStorage.games), original);
  assert.deepEqual(calls, []);
  await btn(p, "Play a full game").click();
  await board(p, replay(9, []));
  const saved = await p.evaluate(() => JSON.parse(localStorage.games));
  assert.equal(saved[0].mode, "solo");
  assert.equal(saved[1].id, game.id);
  assert.equal(p.url(), base);
  const ko = play(before, best)!;
  await p.goto(base + positionPrefix + positionToken(ko, -1));
  await p.locator(".attempt").waitFor();
  await choose(at("E5"));
  await p.getByText(/^Ko\./).waitFor();
  await board(p, ko);
  if (width === 390 || width === 1440) {
    const large = replay(19, [], { handicap: 4, komi: 0.5 });
    await p.goto(base + positionPrefix + positionToken(large, 0));
    await p.getByRole("heading", { name: "White to play" }).waitFor();
    await board(p, large);
    // The corner lies directly above the full-game button after reveal.
    // The synthetic click after a touch lift must not start a game.
    await choose(360);
    await p.locator(".comparison").waitFor();
    await board(p, play(large, 360)!);
    await board(p, play(large, 0)!, 1);
    assert.equal(await btn(p, /Compare with KataGo/).count(), 0);
    await shot(p, "large");
  }
  await p.goto(base + positionPrefix + "bad");
  await btn(p, "Open Moku").waitFor();
  assert.equal(await p.locator(".board").count(), 0);
  await btn(p, "Open Moku").click();
  await board(p, replay(9, []));
  assert.deepEqual(errors, []);
  await context.close();
  console.log("PASS", id);
}
try {
  for (const [w, h] of [
    [390, 844],
    [844, 390],
    [1440, 900],
    [640, 800],
    [320, 640],
    [1024, 700],
  ]) {
    for (const theme of ["light", "dark"] as const) await check(w, h, theme);
  }
} finally {
  await browser.close();
  await server.close();
}

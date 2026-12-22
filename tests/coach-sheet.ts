// What a friend, a phone player and a beginner were promised: no wrong colour
// while an invite opens, a coach panel with nothing cut off, a hint that always
// answers, a clear way out of practice and lesson boards that respond.
import { chromium, type Page } from "playwright";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const dir = process.env.MOKU_PROOF_DIR || "test-results";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: false });
const btn = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: typeof name === "string" });

async function open(width: number, height: number, scheme: "light" | "dark") {
  const phone = width < 500;
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 Chrome/151 Safari/537.36 MistyStep-QA/1.0",
    viewport: { width, height },
    colorScheme: scheme,
    hasTouch: phone,
    isMobile: phone,
  });
  const p = await context.newPage();
  p.setDefaultTimeout(30_000);
  return p;
}

/** A guest who takes White never sees Black's welcome, however slow the join. */
async function joining(
  width: number,
  height: number,
  scheme: "light" | "dark",
) {
  const host = await open(1280, 800, scheme);
  await host.goto(url);
  await btn(host, /^New game/).click();
  await host.locator("dialog").getByText("Play a friend").click();
  await btn(host, /^Live/).click();
  const link = await host.getByLabel("Invite link").inputValue();
  const p = await open(width, height, scheme);
  await p.addInitScript(() => {
    const seen = ((window as any).seen = [] as string[]);
    new MutationObserver(() => {
      const text = document.body?.innerText ?? "";
      if (text !== seen.at(-1)) seen.push(text);
    }).observe(document, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  await p.route("**/api/games/*/join", async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await p.goto(new URL("/" + new URL(link).search, url).href);
  await p.getByRole("heading", { name: "Joining…" }).waitFor();
  await p.screenshot({ path: `${dir}/joining-${width}-${scheme}.png` });
  await p.getByText(/You’re White/).waitFor();
  const seen: string[] = await p.evaluate(() => (window as any).seen);
  assert(seen.some((t) => t.includes("Joining…")));
  for (const t of seen) assert.doesNotMatch(t, /You’re Black|Tap any point/);
  await host.context().close();
  // A code that opens nothing lands on the form that explains itself.
  await p.unroute("**/api/games/*/join");
  await p.goto(url + "/?join=ZZZZZZZZ");
  await p.getByRole("alert").waitFor();
  assert.equal(await p.getByLabel("Invite code").inputValue(), "ZZZZZZZZ");
  await p.context().close();
  console.log(`PASS joining at ${width}, ${scheme}`);
}

async function coach(width: number, height: number, scheme: "light" | "dark") {
  const phone = width < 500;
  const p = await open(width, height, scheme);
  const shot = (name: string) =>
    p.screenshot({ path: `${dir}/${name}-${width}-${scheme}.png` });
  const asks: string[] = [];
  const dropped: string[] = [];
  p.on(
    "request",
    (r) => /\/api\/moku\/(ask|follow)/.test(r.url()) && asks.push(r.url()),
  );
  p.on("requestfailed", (r) =>
    dropped.push(r.url() + " " + r.failure()?.errorText),
  );
  const big = async (selector: string) => {
    if (!phone) return;
    for (const [name, w, h] of await p.locator(selector).evaluateAll((all) =>
      all
        .filter((e) => e.checkVisibility())
        .map((e) => {
          const r = e.getBoundingClientRect();
          return [e.textContent || e.ariaLabel, r.width, r.height] as const;
        }),
    ))
      assert(h >= 43.9 && w >= 43.9, `${name} is ${w}×${h}`);
  };
  await p.goto(url);
  await p.getByText("Your turn", { exact: true }).waitFor();
  await big(".starts button");
  const before = (await p.locator(".board").boundingBox())!;

  await btn(p, "More").click();
  await btn(p, "Ask Moku for a hint").click();
  await p
    .locator(".gloss:not(.waiting):not(.streaming)")
    .waitFor({ timeout: 60_000 });
  await p.locator(".insight .prompts button").first().waitFor();
  await p.waitForTimeout(300);
  await shot("hint");
  const panel = p.locator(".insight");
  const nav = phone ? (await p.locator(".top nav").boundingBox())!.y : height;
  const fits = await panel.evaluate(
    (e) => e.scrollHeight <= e.clientHeight + 1,
  );
  assert(fits, "The panel hides part of itself");
  for (const part of [".prompts", ".composer", ".budget"]) {
    const box = (await panel.locator(part).boundingBox())!;
    assert(box.y + box.height <= nav, part + " starts out of sight");
  }
  await panel.getByText("Other moves and what follows").click();
  await big(".insight :is(button:not(.coord-ref), summary)");
  if (!phone) assert.deepEqual(await p.locator(".board").boundingBox(), before);

  // Stepping through Moku's own line is practice too: the board says so, takes
  // no move, and a hint or Back to game puts the game back.
  const explore = async () => {
    await btn(p, "Next variation move").click();
    await btn(p, "Next variation move").click();
    await p.getByText("Practice", { exact: true }).waitFor();
    await p.getByText("Game unchanged").waitFor();
    assert.equal(await p.locator(".stone.read").count(), 2);
  };
  await explore();
  await shot("line");
  const spot = (await p.locator(".board").boundingBox())!;
  const [x, y] = [spot.x + spot.width * 0.14, spot.y + spot.height * 0.14];
  if (phone) await p.touchscreen.tap(x, y);
  else await p.mouse.click(x, y);
  await p.waitForTimeout(500);
  assert.equal(await p.locator(".stone.read").count(), 2, "A tap left the line");
  await btn(p, "More").click();
  await btn(p, "Ask Moku for a hint").click();
  await p.getByText("Your turn", { exact: true }).waitFor();
  await p.getByText("Move 0", { exact: true }).waitFor();
  assert.equal(await p.locator(".stone.read").count(), 0);
  await p.waitForTimeout(300);
  const again = (await panel.locator(".gloss").boundingBox())!;
  const dock = (await p.locator(".dock").boundingBox())!;
  assert(again.y >= (phone ? dock.y + dock.height : 0), "The hint is hidden");
  assert(again.y + again.height <= nav, "The hint is out of sight");
  await panel.getByText("Other moves and what follows").click();
  await explore();
  await btn(p, "Back to game").click();
  assert.equal(await panel.count(), 0);
  await p.getByText("Your turn", { exact: true }).waitFor();
  await btn(p, "More").click();
  await btn(p, "Ask Moku for a hint").click();
  await panel.getByText("Other moves and what follows").click();

  // Practice: the board says so, the way back is a button, a hint still answers.
  const calls = asks.length;
  await btn(p, /^Why not/).click();
  await p
    .locator(".insight .answer, .follow-alert")
    .first()
    .waitFor({ timeout: 60_000 });
  if (await p.locator(".follow-alert").count())
    throw new Error(await p.locator(".follow-alert").innerText());
  assert.equal(asks.length, calls + 1);
  await p.getByText("Practice", { exact: true }).waitFor();
  await p.getByText("Game unchanged").waitFor();
  await big(".insight :is(button:not(.coord-ref), summary), .dock .primary");
  await btn(p, "Next variation move").scrollIntoViewIfNeeded();
  await btn(p, "Next variation move").click();
  if (phone) {
    // The words pass under the board; the board and the controls share the view.
    await p.mouse.move(width / 2, height - 120);
    await p.mouse.wheel(0, 2000);
    await p.waitForTimeout(400);
    const board = (await p.locator(".board").boundingBox())!;
    assert(board.y >= 50 && board.y < 60, "The board stays put");
    const send = (await btn(p, "Send question").boundingBox())!;
    const back = (await btn(p, "Back to game").boundingBox())!;
    const step = (await btn(p, "Next variation move").boundingBox())!;
    assert(back.y >= board.y + board.height && step.y >= back.y + back.height);
    assert(send.y > step.y && send.y + send.height <= nav);
  }
  await shot("practice");
  await p.evaluate(() => scrollTo(0, 0));
  await btn(p, "More").click();
  await btn(p, "Ask Moku for a hint").click();
  await p.locator(".hint-first").waitFor();
  assert.equal(await p.locator(".insight .answer").count(), 0);
  await p.getByText("Your turn", { exact: true }).waitFor();
  // An earlier question leads to practice; Back to game puts the game back.
  await panel.getByText("Earlier questions").click();
  await panel.locator(".follow details button").click();
  await p.locator(".insight .answer").waitFor();
  await btn(p, "Back to game").click();
  assert.equal(await panel.count(), 0);
  await btn(p, "E5").waitFor();
  assert.equal(await p.locator(".stone.read").count(), 0);
  assert.deepEqual(await p.locator(".board").boundingBox(), before);

  // Sheets reach both edges of a phone, and Settings ends above the navigation.
  for (const name of ["Settings", "New game"]) {
    await btn(p, name === "New game" ? /^New game/ : name).click();
    await p.waitForTimeout(500);
    const box = (await p.locator("dialog").boundingBox())!;
    if (phone) assert.deepEqual([box.x, box.width], [0, width], name);
    if (name === "Settings") {
      for (const text of [
        /^Moku \d/,
        "Privacy Policy",
        "Terms of Service",
        "How Moku’s coach is tested",
      ]) {
        const at = (await p.locator("dialog").getByText(text).boundingBox())!;
        assert(
          at.y + at.height <= box.y + box.height,
          text + " is out of reach",
        );
      }
      await shot("settings");
    }
    await btn(p, "Close").click();
  }

  // Every lesson that says “try” has a board that answers.
  await btn(p, "Learn").click();
  for (const [chapter, point, said] of [
    ["The first stone", "E5", "Not that one"],
    ["The first stone", "C3", "Solved"],
    ["The fight that repeats", "F5", "Solved"],
  ]) {
    await btn(p, new RegExp(chapter)).click();
    await btn(p, "Try this position on the board").click();
    await btn(p, point).click();
    await p.locator(".verdict").getByText(said, { exact: true }).waitFor();
    await shot("lesson-" + point);
    await btn(p, "Back to the lesson").first().click();
  }
  assert.deepEqual(dropped, []);
  await p.context().close();
  console.log(`PASS coach, sheets and lessons at ${width}, ${scheme}`);
}

const runs = await Promise.allSettled([
  joining(1440, 900, "light"),
  joining(390, 844, "dark"),
  coach(1440, 900, "light"),
  coach(1440, 900, "dark"),
  coach(390, 844, "light"),
  coach(390, 844, "dark"),
]);
await browser.close();
for (const r of runs) if (r.status === "rejected") console.error(r.reason);
process.exit(runs.some((r) => r.status === "rejected") ? 1 : 0);

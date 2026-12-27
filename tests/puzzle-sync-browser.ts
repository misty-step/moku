// npm run build && npx tsx tests/puzzle-sync-browser.ts
// Two independent Chrome profiles, the real Worker and a local-only inbox.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import { preview } from "vite";
import worker from "../src/worker";
import { d1 } from "./d1";

const dir = "test-results/puzzle-sync";
await mkdir(dir, { recursive: true });
type Puzzle = { id: string; solution_move: string; tactical_tag: string };
const bank: Puzzle[] = JSON.parse(
  await readFile("data/puzzles/moku_verified_puzzles.json", "utf8"),
).puzzles;
const capture = bank.filter((p) => p.tactical_tag === "atari-capture");
const life = bank.filter((p) => p.tactical_tag === "life-and-death");
const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const url = server.resolvedUrls!.local[0];
const inbox: string[] = [];
const env = {
  DB: d1(),
  BETTER_AUTH_SECRET: crypto.randomUUID(),
  EMAIL: { send: async (m: { text: string }) => inbox.push(m.text) },
  EMAIL_FROM: "moku@example.invalid",
  LIMIT: { limit: async () => ({ success: true }) },
} as unknown as Parameters<typeof worker.fetch>[1];
const browser = await chromium.launch({ channel: "chrome" });
const errors: string[] = [];
let uploads = 0;
async function device(width: number) {
  const page = await browser.newPage({
    userAgent: "Mozilla/5.0 Chrome/151 Safari/537.36 MistyStep-QA/1.0",
    viewport: { width, height: 844 },
    reducedMotion: "reduce",
    isMobile: width === 390,
    hasTouch: width === 390,
    deviceScaleFactor: 2,
  });
  page.setDefaultTimeout(6000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path === "/api/me/puzzles") uploads++;
    if (!path.startsWith("/api/me") && !path.startsWith("/api/auth/"))
      return route.fulfill({ json: {} });
    const res = await worker.fetch(
      new Request(req.url(), {
        method: req.method(),
        headers: {
          ...(await req.allHeaders()),
          "cf-connecting-ip": "203.0.113.17",
        },
        body: req.postData(),
      }),
      env,
      { waitUntil() {} } as unknown as ExecutionContext,
    );
    const headers = Object.fromEntries(res.headers);
    if (res.headers.has("set-cookie"))
      headers["set-cookie"] = res.headers.getSetCookie().join("\n");
    await route.fulfill({
      status: res.status,
      headers,
      body: await res.text(),
    });
  });
  await page.goto(url);
  return page;
}

const button = (p: Page, name: string | RegExp) =>
  p.getByRole("button", { name, exact: true });
async function signIn(p: Page, email: string) {
  await button(p, /^Account: Guest/).click();
  await p.getByLabel("Email").fill(email);
  await button(p, "Email me a sign-in link").click();
  await p.getByText("Check your email").waitFor();
  const opened = p.waitForRequest(
    (req) =>
      req.url().endsWith("/api/events") &&
      req.postDataJSON()?.event === "app_opened",
  );
  await p.goto(inbox.pop()!.match(/http:\/\/\S+/)![0]);
  assert.equal((await opened).postDataJSON().account, "synced");
  await p.getByRole("heading", { name: "Signed in" }).waitFor();
  await p.getByText(email, { exact: false }).waitFor();
  await button(p, "Close").click();
}
const uploaded = (p: Page) =>
  p.waitForResponse(
    (r) => r.url().includes("/api/me/puzzles") && r.status() === 200,
  );
async function open(p: Page, puzzle: Puzzle) {
  await p.goto(url + "#puzzles/" + puzzle.id);
  await p.locator(".puzzle").waitFor();
}
async function solve(p: Page, puzzle: Puzzle) {
  await open(p, puzzle);
  await button(p, puzzle.solution_move).click();
  await p.locator(".across .solved-badge").waitFor();
}
async function profile(p: Page) {
  await button(p, "Settings").click();
  await button(p, /^Your progress/).click();
  await p.locator(".skill-map").waitFor();
}
const pull = (p: Page) =>
  p.evaluate(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
try {
  const laptop = await device(1440);
  const phone = await device(390);
  const email = "player@example.invalid";
  // A legacy badge, nine guest solves and one unfinished hint.
  await laptop.evaluate((id) => {
    localStorage.solved = JSON.stringify([id]);
  }, capture[5].id);
  for (const puzzle of [...capture.slice(0, 4), ...life.slice(0, 5)])
    await solve(laptop, puzzle);
  await open(laptop, capture[4]);
  await button(laptop, "Hint").click();
  assert.equal(uploads, 0);
  await Promise.all([uploaded(laptop), signIn(laptop, email)]);
  await profile(laptop);
  await laptop.getByText("Needs 1 more puzzle", { exact: true }).waitFor();
  await laptop.getByRole("dialog").screenshot({ path: dir + "/before.png" });
  // This device played the old puzzle as a guest. Its attempt is a retry.
  await solve(phone, capture[5]);
  await signIn(phone, email);
  assert.equal(
    await phone.evaluate(
      (id) =>
        JSON.parse(localStorage.puzzleStarts).some(
          (s: { id: string }) => s.id === id,
        ),
      capture[5].id,
    ),
    false,
  );
  await open(phone, capture[5]);
  await phone.locator(".across .solved-badge").waitFor();
  await Promise.all([uploaded(phone), solve(phone, capture[4])]);
  await profile(phone);
  await pull(laptop);
  for (const [name, p] of [
    ["phone", phone],
    ["laptop", laptop],
  ] as const) {
    const map = p.locator(".skill-map");
    await map.getByText("4 of 5 puzzles on the first try").waitFor();
    await map.getByText("5 of 5 puzzles on the first try").waitFor();
    assert.deepEqual(await map.locator(".skill-value").allInnerTexts(), [
      "4.0",
      "5.0",
    ]);
    await p.getByRole("dialog").screenshot({ path: dir + "/" + name + ".png" });
  }
  console.log(
    "Both profiles agree, including the hint, the legacy badge and the open profile.",
  );
  // Lose a puzzle write. Merely returning to the tab should retry it.
  await phone.route("**/api/me/puzzles?*", (route) => route.abort(), {
    times: 1,
  });
  await Promise.all([
    phone.waitForEvent("requestfailed", (req) =>
      req.url().includes("/api/me/puzzles"),
    ),
    open(phone, life[5]).then(() => button(phone, "Hint").click()),
  ]);
  await Promise.all([uploaded(phone), pull(phone)]);
  await pull(laptop);
  await laptop.waitForFunction(
    (id) =>
      JSON.parse(localStorage.puzzleStarts).some(
        (s: { id: string; first: boolean }) => s.id === id && !s.first,
      ),
    life[5].id,
  );
  assert.equal(
    await laptop.evaluate(
      (id) => JSON.parse(localStorage.solved).includes(id),
      life[5].id,
    ),
    false,
  );
  console.log(
    "The next pull retried an interrupted hint upload without adding a solve.",
  );
  await phone.goto(url);
  await button(phone, /^Account: Signed in/).click();
  await button(phone, /^Sign out/).click();
  await phone
    .getByRole("heading", { name: "You’re playing as a guest" })
    .waitFor();
  await button(phone, "Close").click();
  await signIn(phone, "second@example.invalid");
  await profile(phone);
  assert.deepEqual(
    await phone.evaluate(() => [
      JSON.parse(localStorage.solved),
      JSON.parse(localStorage.puzzleStarts),
    ]),
    [[], []],
  );
  assert.equal(await phone.locator(".skill-value").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Switching accounts kept both lists private.");

  // Check a narrow key on the shared phone. Inspect only the scope names in
  // the copied instructions. Never put the secret on the system clipboard.
  await button(phone, "Close").click();
  await button(phone, /^Account: Signed in/).click();
  await button(phone, /^Personal API keys/).click();
  await phone.getByLabel("Game history and moves").uncheck();
  const analysis = phone.getByLabel(/^KataGo analysis/);
  assert(await analysis.isDisabled());
  assert(!(await analysis.isChecked()));
  await phone.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        async writeText(text: string) {
          const key = document.querySelector(".code.key code")?.textContent;
          const valid =
            key &&
            text.includes("GET /api/v1/me") &&
            !text.includes("/games") &&
            !text.includes("KataGo");
          document.body.dataset.scoped = !valid
            ? "invalid"
            : text.includes("Bearer " + key)
              ? "combined"
              : !text.includes(key) && text.includes("Bearer <api_key>")
                ? "instructions"
                : "invalid";
        },
      },
    });
  });
  await button(phone, "Create key").click();
  const copied = () => phone.locator("body").getAttribute("data-scoped");
  await button(phone, "Copy instructions only").click();
  assert.equal(await copied(), "instructions");
  await phone.screenshot({
    path: dir + "/instructions.png",
    maskColor: "#635f58",
    mask: [phone.locator(".code.key code, .keys")],
  });
  await button(phone, "Copy instructions with key").click();
  assert.equal(await copied(), "combined");
  await button(phone, "Revoke My agent").click();
  await phone.getByText("No keys yet.").waitFor();
  assert.deepEqual(errors, []);
  console.log("Profile-only instructions and revocation passed.");
} finally {
  await browser.close();
  await server.close();
}

// End-to-end headless Chrome check for Beginner-only threatened-stone highlights:
// verifies standard play, voice decoupling, Beginner cues (own vs opponent atari
// and ko+atari text), Intermediate/Strong rank gating, Local 2P, Online friend
// games, and Desktop/Phone Light/Dark layout integrity.
import assert from "node:assert/strict";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { mkdir, readFile, stat } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { chromium, type Page } from "playwright";
import { pointIndex } from "../src/geometry";

const at = (v: string) => pointIndex(v, 9)!;
const seq = (text: string) => text.split(" ").map(at);

// Move sequence where Black takes ko at F5 while White's J9 is in atari:
// White (side=2) has own stone J9 in atari; Black (opponent) has ko stone F5 in atari.
const koWithBothAtaris = seq("D5 F6 E6 G5 E4 F4 H9 J9 A1 E5 F5");

// Non-ko position where BOTH Black (E5) and White (A9) are in atari at once.
const bothSidesInAtari = seq("E5 D5 A1 F5 A2 E6 B9 A9 A8 B8");

const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

async function startStaticDist(distDir: string) {
  const server = createServer(
    async (req: IncomingMessage, res: ServerResponse) => {
      const urlPath = (req.url || "/").split("?")[0];
      if (urlPath.startsWith("/api/")) {
        res.writeHead(200, { "content-type": "application/json" });
        if (urlPath === "/api/me") {
          res.end(
            JSON.stringify({ user: null, games: [], solved: [], rank: null }),
          );
        } else if (urlPath === "/api/moku/wake") {
          res.end(JSON.stringify({ ready: true }));
        } else {
          res.end(JSON.stringify({ ok: true }));
        }
        return;
      }
      const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
      const file = resolve(distDir, rel);
      if (!file.startsWith(resolve(distDir))) {
        res.writeHead(403);
        res.end();
        return;
      }
      try {
        const info = await stat(file);
        const target = info.isDirectory() ? join(file, "index.html") : file;
        const body = await readFile(target);
        res.writeHead(200, {
          "content-type": mime[extname(target)] || "application/octet-stream",
        });
        res.end(body);
      } catch {
        const body = await readFile(join(distDir, "index.html"));
        res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        res.end(body);
      }
    },
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  assert(addr && typeof addr === "object");
  return { server, url: `http://127.0.0.1:${addr.port}` };
}

interface Seed {
  games: unknown[];
  current: string;
  voice?: string;
  beginnerCues?: string | null;
  rankGrade?: number | null;
}

async function assertSwitchPill(page: Page, checked: boolean, label: string) {
  const toggle = page.getByRole("switch", { name: /^Beginner cues/ });
  await toggle.waitFor();
  await page.waitForFunction((isOn) => {
    const el = document.querySelector(".cue-toggle");
    const track = el?.querySelector(".switch-track");
    const thumb = el?.querySelector(".switch-thumb");
    if (!track || !thumb) return false;
    const tr = track.getBoundingClientRect();
    const th = thumb.getBoundingClientRect();
    return isOn
      ? Math.abs(tr.right - th.right - 2) < 1
      : Math.abs(th.left - tr.left - 2) < 1;
  }, checked);
  const box = await toggle.evaluate((el) => {
    const labelSpan = el.querySelector(":scope > span:not(.switch-track)");
    const track = el.querySelector(":scope > .switch-track");
    const thumb = el.querySelector(".switch-thumb");
    if (!labelSpan || !track || !thumb) return null;
    return {
      rowWidth: el.getBoundingClientRect().width,
      labelWidth: labelSpan.getBoundingClientRect().width,
      trackRect: track.getBoundingClientRect().toJSON(),
      trackFlex: getComputedStyle(track).flex,
      thumbRect: thumb.getBoundingClientRect().toJSON(),
    };
  });
  assert(box, `${label}: switch elements missing`);
  assert.equal(
    box.trackFlex,
    "0 0 auto",
    `${label}: switch track flex must be none`,
  );
  assert(
    Math.abs(box.trackRect.width - 40) < 0.5 &&
      Math.abs(box.trackRect.height - 24) < 0.5,
    `${label}: switch track must stay 40x24 pill, got ${box.trackRect.width}x${box.trackRect.height}`,
  );
  assert(
    Math.abs(box.thumbRect.width - 20) < 0.5 &&
      Math.abs(box.thumbRect.height - 20) < 0.5,
    `${label}: switch thumb must stay 20x20, got ${box.thumbRect.width}x${box.thumbRect.height}`,
  );
  assert(
    box.labelWidth > box.rowWidth * 0.55,
    `${label}: label text squeezed to ${box.labelWidth}px of ${box.rowWidth}px row`,
  );
}

async function seedAndLoad(page: Page, baseUrl: string, seed: Seed) {
  await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
  await page.evaluate((s) => {
    localStorage.clear();
    localStorage.games = JSON.stringify(s.games);
    localStorage.current = s.current;
    if (s.voice) localStorage.playVoice = s.voice;
    if (s.beginnerCues) localStorage.beginnerCues = s.beginnerCues;
    if (s.rankGrade !== undefined && s.rankGrade !== null) {
      localStorage["rank:"] = JSON.stringify({
        grade: s.rankGrade,
        updated: Date.now(),
      });
    }
  }, seed);
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".board").waitFor();
}

const dir = process.env.MOKU_PROOF_DIR || "test-results/beginner-cues";
await mkdir(dir, { recursive: true });

const dist = resolve("dist");
const { server, url } = process.env.MOKU_TEST_URL
  ? { server: null, url: process.env.MOKU_TEST_URL }
  : await startStaticDist(dist);

const browser = await chromium.launch({
  channel: "chrome",
  headless: true,
});
const errors: string[] = [];

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
    userAgent: "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0",
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push("console.error: " + msg.text());
  });

  const soloGame = {
    id: "solo-ko",
    mode: "solo",
    side: 2,
    updated: Date.now(),
    pos: { size: 9, moves: koWithBothAtaris },
  };
  const soloBothGame = {
    id: "solo-both",
    mode: "solo",
    side: 1,
    updated: Date.now(),
    pos: { size: 9, moves: bothSidesInAtari },
  };

  // 1. Default solo play (quiet voice, Beginner cues unset -> default OFF): clean goban.
  await seedAndLoad(page, url, { games: [soloGame], current: "solo-ko" });
  assert.equal(await page.locator(".stone.atari").count(), 0);
  assert.equal(await page.locator(".stone.atari-own").count(), 0);
  assert.equal(await page.locator(".stone.atari-opponent").count(), 0);
  assert.equal(await page.locator(".speech .cue").count(), 0);
  await page.screenshot({ path: `${dir}/standard-clean-desktop-light.png` });

  // 2. Decoupled from coaching voice: quiet / key / coach / silent all stay clean when Beginner cues OFF.
  for (const voice of ["silent", "quiet", "key", "coach"]) {
    await seedAndLoad(page, url, {
      games: [soloBothGame],
      current: "solo-both",
      voice,
      beginnerCues: "off",
    });
    assert.equal(
      await page.locator(".stone.atari").count(),
      0,
      `voice=${voice} with beginnerCues=off must not highlight stones`,
    );
  }

  // 3. Turn ON Beginner cues via Settings (even while voice="silent"):
  //    own stone in atari gets vermilion ring; opponent atari is NOT marked identically.
  await seedAndLoad(page, url, {
    games: [soloGame],
    current: "solo-ko",
    voice: "silent",
    beginnerCues: "off",
  });
  await page.getByRole("button", { name: "Settings" }).click();
  const toggle = page.getByRole("switch", { name: /^Beginner cues/ });
  await toggle.waitFor();
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  await assertSwitchPill(page, false, "settings-off-desktop-light");
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-checked"), "true");
  await assertSwitchPill(page, true, "settings-on-desktop-light");
  await page.screenshot({
    path: `${dir}/settings-beginner-on-desktop-light.png`,
  });
  await page.keyboard.press("Escape");

  // White's J9 (own stone) is marked; Black's F5 (opponent ko stone) is clean.
  assert.equal(await page.locator(".stone.atari").count(), 1);
  assert.equal(await page.locator(".stone.atari-own").count(), 1);
  const j9 = page.locator(`button[data-at="${at("J9")}"]`);
  const f5 = page.locator(`button[data-at="${at("F5")}"]`);
  assert.match(
    (await j9.getAttribute("aria-label")) || "",
    /your stone in atari/,
  );
  assert.equal(await j9.locator(".stone.atari.atari-own").count(), 1);
  assert.equal(await f5.locator(".stone.atari").count(), 0);
  assert.equal(
    await j9
      .locator(".stone")
      .evaluate((el) => getComputedStyle(el).outlineStyle),
    "solid",
  );
  assert.equal(
    await f5
      .locator(".stone")
      .evaluate((el) => getComputedStyle(el).outlineStyle),
    "none",
  );
  // Cue text preserves own atari warning alongside ko notice.
  const cueText = await page.locator(".speech .cue").innerText();
  assert.match(cueText, /your stone at J9 has one liberty left\./);
  assert.match(cueText, /Ko: no retaking at E5 yet\./);
  await page.screenshot({ path: `${dir}/beginner-on-desktop-light.png` });

  // 4. Turn OFF Beginner cues via Settings: returns immediately to clean goban.
  await page.getByRole("button", { name: "Settings" }).click();
  await toggle.click();
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator(".stone.atari").count(), 0);
  assert.equal(await page.locator(".speech .cue").count(), 0);

  // 5. Intermediate (10k) and Strong (1d) games stay clean even if localStorage.beginnerCues="on".
  for (const [grade, label] of [
    [10, "10 kyu"],
    [0, "1 dan"],
  ] as const) {
    await seedAndLoad(page, url, {
      games: [soloGame],
      current: "solo-ko",
      beginnerCues: "on",
      rankGrade: grade,
    });
    assert.equal(
      await page.locator(".stone.atari").count(),
      0,
      `rank ${label} must have clean tournament goban`,
    );
    assert.equal(await page.locator(".speech .cue").count(), 0);
    await page.getByRole("button", { name: "Settings" }).click();
    const rankSwitch = page.getByRole("switch", { name: /^Beginner cues/ });
    assert.equal(await rankSwitch.isDisabled(), true);
    assert.equal(await rankSwitch.getAttribute("aria-checked"), "false");
    assert.match(await rankSwitch.innerText(), new RegExp(`Off at ${label}`));
    await assertSwitchPill(page, false, `settings-disabled-${label}`);
    await page.keyboard.press("Escape");
  }

  // 6. Local 2-player (Pass & Play) stays clean even when Beginner cues="on".
  await seedAndLoad(page, url, {
    games: [
      {
        id: "local-atari",
        mode: "local",
        updated: Date.now(),
        pos: { size: 9, moves: bothSidesInAtari },
      },
    ],
    current: "local-atari",
    beginnerCues: "on",
  });
  assert.equal(await page.locator(".stone.atari").count(), 0);
  assert.equal(await page.locator(".speech .cue").count(), 0);

  // 7. Online Live & Correspondence friend games stay clean even when Beginner cues="on".
  for (const mode of ["live", "correspondence"] as const) {
    await seedAndLoad(page, url, {
      games: [
        {
          id: `online-${mode}`,
          mode,
          updated: Date.now(),
          pos: { size: 9, moves: koWithBothAtaris },
          online: {
            me: 2,
            joined: true,
            deadline: Date.now() + 3_600_000,
          },
        },
      ],
      current: `online-${mode}`,
      beginnerCues: "on",
    });
    assert.equal(
      await page.locator(".stone.atari").count(),
      0,
      `online ${mode} must never highlight threatened stones`,
    );
    assert.equal(await page.locator(".speech .cue").count(), 0);
  }

  // 8. Responsive Desktop (1440x900) and Phone (390x844) in Light & Dark themes.
  for (const [width, height, tag] of [
    [1440, 900, "desktop"],
    [390, 844, "phone"],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await seedAndLoad(page, url, {
        games: [soloGame],
        current: "solo-ko",
        beginnerCues: "on",
      });
      assert.equal(await page.locator(".stone.atari-own").count(), 1);
      const overflow = await page.evaluate(
        () => document.body.scrollWidth - innerWidth,
      );
      assert(
        overflow <= 0,
        `${tag}-${colorScheme} horizontal overflow ${overflow}`,
      );
      await page.screenshot({
        path: `${dir}/beginner-${tag}-${colorScheme}.png`,
      });

      await page.getByRole("button", { name: "Settings" }).click();
      await assertSwitchPill(page, true, `settings-${tag}-${colorScheme}`);
      const drawerOverflow = await page.evaluate(
        () => document.body.scrollWidth - innerWidth,
      );
      assert(
        drawerOverflow <= 0,
        `${tag}-${colorScheme} settings overflow ${drawerOverflow}`,
      );
      await page.screenshot({
        path: `${dir}/settings-${tag}-${colorScheme}.png`,
      });
      await page.keyboard.press("Escape");
    }
  }

  assert.deepEqual(errors, []);
  console.log(
    "PASS beginner-cues-browser: standard clean goban, voice decoupling, own-vs-opponent atari, ko+atari text, Intermediate/Strong/2P/Online suppression, and desktop/phone light/dark themes",
  );
} finally {
  await browser.close();
  server?.close();
}

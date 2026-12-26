// npm run build && npx tsx tests/ui-unslop-browser.ts
// Headless Chrome audit across 1440x900 and 390x844 in Light and Dark modes.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, type Page } from "playwright";
import { preview } from "vite";
import worker from "../src/worker";
import { harness } from "./coaching-harness";

const outDir = process.env.MOKU_PROOF_DIR || "/tmp/moku-ui-audit";
const strict = process.env.MOKU_UI_STRICT === "1";
await mkdir(outDir, { recursive: true });

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
const baseUrl = server.resolvedUrls!.local[0].replace(/\/$/, "");

const { DB, ENGINE } = harness().env;
const env = {
  REVISION: "audit-local",
  DB,
  ENGINE,
  LIMIT: { limit: async () => ({ success: true }) },
  COACH_LIMIT: { limit: async () => ({ success: true }) },
} as unknown as Parameters<typeof worker.fetch>[1];

const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: true,
});

interface LowContrast {
  text: string;
  tag: string;
  cls: string;
  ratio: number;
  color: string;
  bg: string;
  fontSize: number;
}

interface PageMetrics {
  overflowX: number;
  bodyOverflowX: number;
  board: { x: number; y: number; w: number; h: number } | null;
  lowContrast: LowContrast[];
  fonts: { tag: string; text: string; font: string }[];
}

const AUDIT_SCRIPT = `(() => {
  function parse(css) {
    const m = css.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
    if (!m) return null;
    return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  }
  function lum(rgb) {
    function f(c) {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
  }
  function blend(fg, bg) {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  }
  function effectiveBg(el) {
    const stack = [];
    let cur = el;
    while (cur) {
      const bg = parse(getComputedStyle(cur).backgroundColor);
      if (bg && bg[3] > 0) stack.push(bg);
      cur = cur.parentElement;
    }
    let out = [255, 255, 255, 1];
    for (let i = stack.length - 1; i >= 0; i--) out = blend(stack[i], out);
    return out;
  }
  function contrast(a, b) {
    const la = lum(a), lb = lum(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }
  const lowContrast = [];
  const seen = new Set();
  for (const el of document.querySelectorAll("body *")) {
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    const st = getComputedStyle(el);
    if (st.visibility === "hidden" || st.display === "none" || Number(st.opacity) < 0.05) continue;
    const placeholder = el.matches(":placeholder-shown") ? el.placeholder : "";
    const directText = placeholder || [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => (n.textContent || "").trim())
      .join(" ")
      .trim();
    if (!directText) continue;
    if (el.closest(".coords")) continue;
    const ink = placeholder ? getComputedStyle(el, "::placeholder") : st;
    const fg = parse(ink.color);
    if (!fg) continue;
    if (placeholder) fg[3] *= Number(ink.opacity);
    const bg = effectiveBg(el);
    const fgBlended = fg[3] < 1 ? blend(fg, bg) : fg;
    const ratio = contrast(fgBlended, bg);
    const fontSize = parseFloat(ink.fontSize);
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && Number(ink.fontWeight) >= 700);
    const threshold = isLarge ? 3.0 : 4.5;
    if (ratio < threshold) {
      const key = el.tagName + "." + el.className + ":" + directText.slice(0, 20);
      if (!seen.has(key)) {
        seen.add(key);
        lowContrast.push({
          text: directText.slice(0, 40),
          tag: el.tagName,
          cls: String(el.className).slice(0, 40),
          ratio: Number(ratio.toFixed(2)),
          color: ink.color,
          bg: "rgb(" + Math.round(bg[0]) + "," + Math.round(bg[1]) + "," + Math.round(bg[2]) + ")",
          fontSize: Math.round(fontSize),
        });
      }
    }
  }
  const board = document.querySelector(".board")?.getBoundingClientRect();
  const fonts = [...document.querySelectorAll("h1, h2, h3, body")].map((el) => ({
    tag: el.tagName,
    text: (el.textContent || "").trim().slice(0, 25),
    font: getComputedStyle(el).fontFamily,
  }));
  return {
    overflowX: document.documentElement.scrollWidth - window.innerWidth,
    bodyOverflowX: document.body.scrollWidth - window.innerWidth,
    board: board ? { x: Math.round(board.x), y: Math.round(board.y), w: Math.round(board.width), h: Math.round(board.height) } : null,
    lowContrast,
    fonts: fonts.slice(0, 6),
  };
})()`;

async function auditPage(
  page: Page,
  label: string,
  width: number,
  height: number,
  scheme: "light" | "dark",
) {
  await page.emulateMedia({ colorScheme: scheme });
  await page.waitForTimeout(350);
  await page.evaluate(() => document.fonts.ready);
  const metrics = (await page.evaluate(AUDIT_SCRIPT)) as PageMetrics;
  await page.screenshot({
    path: `${outDir}/${label}-${width}x${height}-${scheme}.png`,
    fullPage: false,
  });
  console.log(JSON.stringify({ label, width, height, scheme, ...metrics }));
  if (strict) {
    assert(
      metrics.overflowX <= 0 && metrics.bodyOverflowX <= 0,
      `${label} ${width}x${height} ${scheme} horizontal overflow: ${metrics.overflowX}/${metrics.bodyOverflowX}`,
    );
    if (metrics.board) {
      assert(
        Math.abs(metrics.board.w - metrics.board.h) <= 2,
        `${label} ${width}x${height} ${scheme} board not square: ${metrics.board.w}x${metrics.board.h}`,
      );
      assert(
        metrics.board.x >= 0 && metrics.board.x + metrics.board.w <= width + 1,
        `${label} ${width}x${height} ${scheme} board clipped horizontally`,
      );
    }
    assert.deepEqual(
      metrics.lowContrast,
      [],
      `${label} ${width}x${height} ${scheme} contrast issues`,
    );
  }
}

const consoleErrors: string[] = [];
const networkErrors: string[] = [];

try {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ] as const) {
    const context = await browser.newContext({
      viewport: { width, height },
      userAgent: "Mozilla/5.0 Chrome/150 Safari/537.36 MistyStep-QA/1.0",
    });
    const page = await context.newPage();
    page.on("pageerror", (e) =>
      consoleErrors.push(`${width} pageerror: ${e.message}`),
    );
    page.on("console", (msg) => {
      if (msg.type() === "error")
        consoleErrors.push(`${width} console.error: ${msg.text()}`);
    });
    page.on("response", (res) => {
      if (res.status() >= 400)
        networkErrors.push(`${width} HTTP ${res.status()} ${res.url()}`);
    });
    await page.route("**/api/**", async (route) => {
      const req = route.request();
      const res = await worker.fetch(
        new Request(req.url(), {
          method: req.method(),
          headers: {
            ...(await req.allHeaders()),
            "cf-connecting-ip": "203.0.113.9",
          },
          body: req.postData(),
        }),
        env,
        { waitUntil() {} } as unknown as ExecutionContext,
      );
      await route.fulfill({
        status: res.status,
        headers: Object.fromEntries(res.headers),
        body: await res.text(),
      });
    });

    await page.goto(baseUrl + "/", { waitUntil: "networkidle" });
    await page.locator(".board").waitFor();
    for (const scheme of ["light", "dark"] as const) {
      await auditPage(page, "home", width, height, scheme);
    }

    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("button", { name: "Ask Moku for a hint" }).click();
    await page.getByPlaceholder("What if I play…").waitFor();
    for (const scheme of ["light", "dark"] as const) {
      await auditPage(page, "hint", width, height, scheme);
    }
    await page.getByRole("button", { name: "Close Moku’s read" }).click();

    // Open Settings drawer too to inspect dialog typography & contrast
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("dialog", { name: "Settings" }).waitFor();
    for (const scheme of ["light", "dark"] as const) {
      await auditPage(page, "settings", width, height, scheme);
    }
    await page.keyboard.press("Escape");

    await page.goto(baseUrl + "/#puzzles", { waitUntil: "networkidle" });
    await page.locator(".puzzles, .puzzle, .study").first().waitFor();
    for (const scheme of ["light", "dark"] as const) {
      await auditPage(page, "puzzles", width, height, scheme);
    }

    await page.goto(baseUrl + "/#learn", { waitUntil: "networkidle" });
    await page.locator(".study").first().waitFor();
    for (const scheme of ["light", "dark"] as const) {
      await auditPage(page, "learn", width, height, scheme);
    }

    await page.goto(baseUrl + "/privacy.html", { waitUntil: "networkidle" });
    for (const scheme of ["light", "dark"] as const) {
      await auditPage(page, "privacy", width, height, scheme);
    }

    await context.close();
  }
  console.log("CONSOLE_ERRORS:", JSON.stringify(consoleErrors));
  console.log("NETWORK_ERRORS:", JSON.stringify(networkErrors));
  if (strict) {
    assert.deepEqual(consoleErrors, [], "Console/page errors found");
    assert.deepEqual(networkErrors, [], "Network >=400 errors found");
  }
} finally {
  await browser.close();
  await server.httpServer.close();
}

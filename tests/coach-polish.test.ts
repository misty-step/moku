import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { CoachingStatus } from "../src/billing";
import {
  PassiveGlossGuard,
  coachStateLabel,
  deriveCoachState,
} from "../src/coach-state";
import {
  CoachingBudget,
  FREE_FOREVER_NOTE,
  formatFreeBudget,
  formatProBudget,
} from "../src/CoachingBudget";
import { CoordinatesIcon } from "../src/ui";

const baseState = {
  voice: "key" as const,
  engineThinking: false,
  asking: false,
  readReady: false,
  readFailed: false,
  expectingGloss: false,
  activeGloss: undefined,
  followPending: false,
  followActive: null,
  passiveThinking: false,
  speakingVisible: false,
};

test("engineThinking (KataGo move selection) never triggers coach Thinking…", () => {
  assert.equal(
    deriveCoachState({ ...baseState, voice: "key", engineThinking: true }),
    "quiet",
  );
  assert.equal(
    deriveCoachState({ ...baseState, voice: "coach", engineThinking: true }),
    "quiet",
  );
  assert.equal(
    deriveCoachState({ ...baseState, voice: "silent", engineThinking: true }),
    "silent",
  );
  assert.equal(coachStateLabel.thinking, "Thinking…");
});

test("canonical coach state transitions cleanly across play and review Ask Moku flows", () => {
  // Explicit Ask Moku enters Thinking… immediately while !read
  assert.equal(
    deriveCoachState({ ...baseState, asking: true, readReady: false }),
    "thinking",
  );
  // Seamless Thinking… when read arrives and live Ask Moku expects gloss
  assert.equal(
    deriveCoachState({
      ...baseState,
      asking: true,
      readReady: true,
      expectingGloss: true,
    }),
    "thinking",
  );
  // Active gloss composing before first delta stays Thinking…
  assert.equal(
    deriveCoachState({
      ...baseState,
      asking: true,
      readReady: true,
      activeGloss: { text: "", done: false, status: "Looking at the top moves…" },
    }),
    "thinking",
  );
  // Once gloss text streams or completes, canonical state is Coaching
  assert.equal(
    deriveCoachState({
      ...baseState,
      asking: true,
      readReady: true,
      activeGloss: { text: "D4 settles the corner.", done: true },
    }),
    "coaching",
  );
  // Pending follow-up immediately enters Thinking… even when an earlier note was visible
  assert.equal(
    deriveCoachState({
      ...baseState,
      asking: true,
      readReady: true,
      activeGloss: { text: "D4 settles the corner.", done: true },
      followPending: true,
    }),
    "thinking",
  );
  // Follow-up reply transitions to Coaching
  assert.equal(
    deriveCoachState({
      ...baseState,
      asking: true,
      readReady: true,
      followActive: { text: "E5 keeps both sides connected." },
    }),
    "coaching",
  );
  // Silent voice stays Silent during passive play, even if passiveThinking were flagged
  assert.equal(
    deriveCoachState({
      ...baseState,
      voice: "silent",
      passiveThinking: true,
      speakingVisible: true,
    }),
    "silent",
  );
  // Passive debounced thinking and visible speech
  assert.equal(
    deriveCoachState({ ...baseState, voice: "coach", passiveThinking: true }),
    "thinking",
  );
  assert.equal(
    deriveCoachState({ ...baseState, voice: "coach", speakingVisible: true }),
    "coaching",
  );
});

test("PassiveGlossGuard debounces quick silent passes without flashing Thinking…", async () => {
  const transitions: boolean[] = [];
  const guard = new PassiveGlossGuard((v) => transitions.push(v), 40);
  const req = guard.start({ gameId: "g1", at: 4 });
  assert.equal(guard.isThinking, false);
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(guard.finish(req.id), true);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(transitions, []);
  assert.equal(guard.isThinking, false);
});

test("PassiveGlossGuard shows Thinking… after debounce and clears cleanly on finish or error", async () => {
  const transitions: boolean[] = [];
  const guard = new PassiveGlossGuard((v) => transitions.push(v), 25);
  const req = guard.start({ gameId: "g1", at: 4 });
  await new Promise((r) => setTimeout(r, 45));
  assert.equal(guard.isThinking, true);
  assert.deepEqual(transitions, [true]);
  assert.equal(guard.finish(req.id), true);
  assert.equal(guard.isThinking, false);
  assert.deepEqual(transitions, [true, false]);
});

test("PassiveGlossGuard ignores stale responses after new move, undo, game switch, or resign", async () => {
  const transitions: boolean[] = [];
  const guard = new PassiveGlossGuard((v) => transitions.push(v), 20);

  // 1. New move invalidates previous request
  const moveReq = guard.start({ gameId: "g1", at: 4 });
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(guard.isThinking, true);
  guard.cancelIfStale({ gameId: "g1", at: 5 });
  assert.equal(guard.isThinking, false);
  assert.equal(moveReq.signal.aborted, true);
  assert.equal(guard.finish(moveReq.id), false);
  assert.equal(guard.isThinking, false);

  // 2. Undo invalidates previous request
  const undoReq = guard.start({ gameId: "g1", at: 6 });
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(guard.isThinking, true);
  guard.cancelIfStale({ gameId: "g1", at: 4 });
  assert.equal(guard.isThinking, false);
  assert.equal(undoReq.signal.aborted, true);
  assert.equal(guard.finish(undoReq.id), false);

  // 3. Game switch invalidates previous request
  const switchReq = guard.start({ gameId: "g1", at: 4 });
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(guard.isThinking, true);
  guard.cancelIfStale({ gameId: "g2", at: 4 });
  assert.equal(guard.isThinking, false);
  assert.equal(switchReq.signal.aborted, true);
  assert.equal(guard.finish(switchReq.id), false);

  // 4. Resign / cancel clears immediately
  const resignReq = guard.start({ gameId: "g2", at: 4 });
  await new Promise((r) => setTimeout(r, 35));
  assert.equal(guard.isThinking, true);
  guard.cancel();
  assert.equal(guard.isThinking, false);
  assert.equal(resignReq.signal.aborted, true);
  assert.equal(guard.finish(resignReq.id), false);
});

const freePrePaywall: CoachingStatus = {
  plan: "free",
  status: null,
  cancelAtPeriodEnd: false,
  currentPeriodEnd: null,
  priceUsd: 7,
  billingOn: true,
  freeLimit: 5,
  freeUsed: 2,
  freeRemaining: 3,
  proDailyLimit: 25,
  proDailyUsed: 0,
  proMonthlyLimit: 250,
  proMonthlyUsed: 0,
};

const freeExhausted: CoachingStatus = {
  ...freePrePaywall,
  freeUsed: 5,
  freeRemaining: 0,
};

const proZeroUsage: CoachingStatus = {
  plan: "pro",
  status: "active",
  cancelAtPeriodEnd: false,
  currentPeriodEnd: Date.UTC(2027, 0, 20),
  priceUsd: 7,
  billingOn: true,
  freeLimit: 5,
  freeUsed: 5,
  freeRemaining: 0,
  proDailyLimit: 25,
  proDailyUsed: 0,
  proMonthlyLimit: 250,
  proMonthlyUsed: 0,
};

const proMidUsage: CoachingStatus = {
  ...proZeroUsage,
  proDailyUsed: 4,
  proMonthlyUsed: 18,
};

test("CoachingBudget renders dynamic server limits for free tier (pre-paywall & exhausted) across all 3 variants", () => {
  assert.equal(
    formatFreeBudget(freePrePaywall),
    "3 of 5 free coaching replies left",
  );
  for (const variant of ["insight", "voice", "account"] as const) {
    const html = renderToStaticMarkup(
      createElement(CoachingBudget, {
        coaching: freePrePaywall,
        variant,
        signedIn: true,
        onOpenAccount: () => {},
        onUpgrade: () => {},
      }),
    );
    assert.match(html, /3 of 5 free coaching replies left/);
    assert.ok(
      html.includes(FREE_FOREVER_NOTE.replace("&", "&amp;")),
      `${variant} pre-paywall must reassure players that KataGo play, puzzles, Learn & engine reads stay free forever`,
    );
  }

  // Exhausted / paywalled insight state
  const paywallHtml = renderToStaticMarkup(
    createElement(CoachingBudget, {
      coaching: freeExhausted,
      variant: "insight",
      signedIn: true,
      paywalled: true,
      onUpgrade: () => {},
      onOpenAccount: () => {},
    }),
  );
  assert.match(paywallHtml, /0 of 5 free coaching replies left/);
  assert.match(paywallHtml, /\$7\/mo/);
  assert.ok(paywallHtml.includes(FREE_FOREVER_NOTE.replace("&", "&amp;")));
});

test("CoachingBudget renders dynamic Pro daily and monthly counts from usage 0 upward across all 3 variants", () => {
  assert.equal(
    formatProBudget(proZeroUsage),
    "0 / 25 today · 0 / 250 this month",
  );
  assert.equal(
    formatProBudget(proMidUsage),
    "4 / 25 today · 18 / 250 this month",
  );

  for (const variant of ["insight", "voice", "account"] as const) {
    const zeroHtml = renderToStaticMarkup(
      createElement(CoachingBudget, {
        coaching: proZeroUsage,
        variant,
        signedIn: true,
        onOpenAccount: () => {},
      }),
    );
    assert.match(
      zeroHtml,
      /0 \/ 25 today · 0 \/ 250 this month/,
      `${variant} must show Pro daily & monthly usage starting from 0`,
    );

    const midHtml = renderToStaticMarkup(
      createElement(CoachingBudget, {
        coaching: proMidUsage,
        variant,
        signedIn: true,
        onOpenAccount: () => {},
      }),
    );
    assert.match(midHtml, /4 \/ 25 today · 18 \/ 250 this month/);
  }
});

test("CoordinatesIcon renders inline currentColor SVG and main.tsx wires stable accessible coordinates toggle", () => {
  const iconHtml = renderToStaticMarkup(createElement(CoordinatesIcon));
  assert.match(iconHtml, /<svg[^>]*stroke="currentColor"/);
  assert.match(iconHtml, /aria-hidden="true"/);
  assert.ok(!iconHtml.includes("A1"), "SVG icon must not contain A1 text");

  const mainSource = readFileSync(
    new URL("../src/main.tsx", import.meta.url),
    "utf8",
  );
  assert.match(
    mainSource,
    /className="coordinate-toggle"[\s\S]*?aria-pressed=\{coordinates\}[\s\S]*?aria-label="Board coordinates"[\s\S]*?<CoordinatesIcon \/>/,
  );
  assert.ok(
    !mainSource.includes("Board coordinates: ") === false,
    "Coordinates button should set dynamic on/off title tooltip",
  );
  assert.ok(
    !mainSource.includes(">A1<") && !mainSource.includes("\n                A1\n"),
    "Coordinates button must no longer render raw A1 text",
  );
});

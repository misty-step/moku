import type { Voice } from "./teacher";

/** Canonical coach status shared across play and review modes. */
export type CoachState = "silent" | "quiet" | "thinking" | "coaching";

export interface CoachStateInput {
  voice: Voice;
  /** KataGo choosing White's stone — strictly separate from coach state so
   * normal AI moves never flicker Quiet → Thinking… → Quiet. */
  engineThinking?: boolean;
  /** Ask Moku drawer is open for the current position. */
  asking: boolean;
  /** Engine read has arrived for the open Ask Moku position. */
  readReady: boolean;
  /** Engine read failed for the open Ask Moku position. */
  readFailed: boolean;
  /** True when live Ask Moku is about to stream a coach note immediately after read. */
  expectingGloss?: boolean;
  /** Active streamed Ask Moku gloss state for this position. */
  activeGloss?: {
    text: string;
    done: boolean;
    status?: string;
    notice?: { code?: string; text: string };
  } | null;
  /** Pending Ask Moku follow-up question. */
  followPending: boolean;
  /** Active Ask Moku follow-up exchange. */
  followActive?: { text: string | null } | null;
  /** Debounced passive mid-game gloss in-flight for the current game & move. */
  passiveThinking: boolean;
  /** Passive coaching remark currently visible above the board. */
  speakingVisible: boolean;
}

export const coachStateLabel: Record<CoachState, string> = {
  silent: "Silent",
  quiet: "Quiet",
  thinking: "Thinking…",
  coaching: "Coaching",
};

/** Derive one canonical coach state across play and review modes.
 * Deliberately ignores `engineThinking` so KataGo stone selection never flips
 * coach status into `Thinking…`. */
export function deriveCoachState(input: CoachStateInput): CoachState {
  const {
    voice,
    asking,
    readReady,
    readFailed,
    expectingGloss = false,
    activeGloss,
    followPending,
    followActive,
    passiveThinking,
    speakingVisible,
  } = input;

  // Explicit Ask Moku / follow-up requests enter Thinking… immediately.
  if (asking) {
    if (followPending) return "thinking";
    if (!readReady && !readFailed) return "thinking";
    if (!followActive && activeGloss && !activeGloss.done && !activeGloss.text)
      return "thinking";
    if (
      !followActive &&
      readReady &&
      !readFailed &&
      activeGloss === undefined &&
      expectingGloss
    )
      return "thinking";
  }

  // Visible coaching note (follow-up, Ask Moku gloss, or passive remark).
  if (asking && followActive) {
    return followActive.text
      ? "coaching"
      : voice === "silent"
        ? "silent"
        : "quiet";
  }
  if (asking && activeGloss?.text) return "coaching";
  if (voice !== "silent" && speakingVisible) return "coaching";

  // Debounced passive mid-game evaluation.
  if (voice !== "silent" && passiveThinking) return "thinking";

  return voice === "silent" ? "silent" : "quiet";
}

export interface PassiveGlossTarget {
  gameId: string;
  at: number;
}

/** Monotonic request-ID guard with ~250ms debounce for passive mid-game glosses.
 * Cancels cleanly on any new move, undo, game switch, resign, mode change, or error
 * so stale responses are ignored and Thinking… can never stay stuck. */
export class PassiveGlossGuard {
  private requestId = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private controller: AbortController | null = null;
  private target: PassiveGlossTarget | null = null;
  private visible = false;
  private readonly debounceMs: number;
  private readonly onChange: (thinking: boolean) => void;

  constructor(onChange: (thinking: boolean) => void, debounceMs = 250) {
    this.onChange = onChange;
    this.debounceMs = debounceMs;
  }

  private setVisible(next: boolean) {
    if (this.visible === next) return;
    this.visible = next;
    this.onChange(next);
  }

  private clearTimer() {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  /** Begin tracking a passive gloss for a specific game & move count. */
  start(target: PassiveGlossTarget): { id: number; signal: AbortSignal } {
    this.clearTimer();
    this.controller?.abort();
    const id = ++this.requestId;
    const controller = new AbortController();
    this.controller = controller;
    this.target = target;
    this.setVisible(false);
    this.timer = setTimeout(() => {
      if (this.requestId !== id) return;
      this.timer = null;
      this.setVisible(true);
    }, this.debounceMs);
    return { id, signal: controller.signal };
  }

  /** True only while `id` matches the active in-flight passive gloss request. */
  isCurrent(id: number): boolean {
    return id === this.requestId;
  }

  /** Complete request `id`. Returns true if it was still current, false if stale. */
  finish(id: number): boolean {
    if (id !== this.requestId) return false;
    this.clearTimer();
    this.controller = null;
    this.target = null;
    this.setVisible(false);
    return true;
  }

  /** Cancel any in-flight passive gloss unless it still matches `current`. */
  cancelIfStale(current: PassiveGlossTarget | null): void {
    if (!this.target) return;
    if (
      !current ||
      this.target.gameId !== current.gameId ||
      this.target.at !== current.at
    ) {
      this.cancel();
    }
  }

  /** Immediately invalidate any in-flight passive gloss and clear Thinking…. */
  cancel(): void {
    this.requestId++;
    this.clearTimer();
    this.controller?.abort();
    this.controller = null;
    this.target = null;
    this.setVisible(false);
  }

  get isThinking(): boolean {
    return this.visible;
  }
}

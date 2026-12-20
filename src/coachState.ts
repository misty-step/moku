import type { CoachingStatus } from "./billing";
import type { Voice } from "./teacher";

export function playVoice(choice: Voice, status?: CoachingStatus): Voice {
  if (choice === "silent" || choice === "quiet") return choice;
  if (!status || status.plan === "free") return "quiet";
  if (status.plan === "pro" || status.steppedDown) return "key";
  return choice;
}

// Only the current request can speak, including after undo and replay of
// the very same position. An engine move has no place in this state machine.
export class PassiveRequest {
  private id = 0;
  private controller?: AbortController;
  cancel() {
    this.id++;
    this.controller?.abort();
    this.controller = undefined;
  }
  start() {
    this.cancel();
    const id = this.id;
    this.controller = new AbortController();
    return { signal: this.controller.signal, current: () => id === this.id };
  }
}

export function coachState(voice: Voice, waiting: boolean, speaking: boolean) {
  return waiting
    ? "Thinking…"
    : speaking
      ? "Coaching"
      : voice === "silent"
        ? "Silent"
        : "Quiet";
}

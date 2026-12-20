import { checkProperty, gen } from "@anomaly/tear/pbt";
import { update, type Thread } from "../src/dialogue";
import assert from "node:assert/strict";

export function dialogueHistory(replay?: string) {
  return checkProperty(
    { name: "Board discussion", seed: 1754, maxRuns: 400, replay },
    gen.array(gen.int({ min: 0, max: 5 }), { minLength: 1, maxLength: 45 }),
    (history) => {
      let thread: Thread = { history: [] };
      const accepted: string[] = [];
      let waiting: string | undefined;
      for (const [i, action] of history.entries()) {
        const previous = JSON.stringify(thread);
        const before = thread;
        switch (action) {
          case 0:
          case 1:
            waiting = "Test move " + i;
            thread = update(thread, { type: "ask", question: waiting });
            break;
          case 2:
            if (waiting) accepted.unshift(waiting);
            thread = update(thread, {
              type: "answer",
              answer: { lines: [], forced: [], text: "response" },
            });
            waiting = undefined;
            break;
          case 3:
            thread = update(thread, { type: "fail", error: "offline" });
            waiting = undefined;
            break;
          case 4:
            thread = update(thread, {
              type: "show",
              item: thread.history.at(-1),
            });
            waiting = undefined;
            break;
          case 5:
            thread = update(thread, { type: "show" });
            assert.equal(thread.active, undefined);
            waiting = undefined;
            break;
        }
        assert.equal(JSON.stringify(before), previous);
        assert.deepEqual(
          thread.history.map((e) => e.question),
          accepted,
        );
        assert.equal(thread.pending, waiting);
        if (thread.active) assert(thread.history.includes(thread.active));
      }
    },
  );
}

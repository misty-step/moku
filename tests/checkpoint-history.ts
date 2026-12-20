import { checkProperty, gen } from "@anomaly/tear/pbt";
import assert from "node:assert/strict";
import { saveCheckpoint, checkpoint } from "../src/checkpoint";
import { d1 } from "./d1";

export function checkpointHistory(replay?: string) {
  return checkProperty(
    {
      name: "Account rank checkpoints survive delayed writes",
      seed: 339,
      maxRuns: 75,
      replay,
    },
    gen.array(gen.int({ min: 1, max: 50 }), { minLength: 2, maxLength: 20 }),
    async (history) => {
      const db = d1();
      const last = [0, 0];
      for (const updated of history) {
        const owner = updated % 2;
        await saveCheckpoint(db, String(owner), {
          updated,
          grade: updated % 26,
        });
        last[owner] = Math.max(last[owner], updated);
        for (const [i, t] of last.entries()) {
          const stored = await checkpoint(db, String(i));
          assert.equal(stored?.updated ?? 0, t);
          if (t) assert.equal(stored?.grade, t % 26);
        }
      }
    },
  );
}

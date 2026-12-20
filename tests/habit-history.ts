import { checkProperty, gen } from "@anomaly/tear/pbt";
import assert from "node:assert/strict";
import { store } from "../src/accounts";
import { habits } from "../src/habits";
import { d1 } from "./d1";

// Both accounts use the same ids. Even a single stale write, undo, or
// sign-in switch must leave a report matching the newest authoritative rows.
export function habitHistory(replay?: string) {
  return checkProperty(
    {
      name: "Habit reports stay with the latest game and its owner",
      seed: 709,
      maxRuns: 80,
      replay,
    },
    gen.array(gen.int({ min: 0, max: 31 }), { minLength: 1, maxLength: 24 }),
    async (history) => {
      const db = d1();
      const model = [new Map<number, number>(), new Map<number, number>()];
      for (const [i, event] of history.entries()) {
        const owner = event % 2,
          id = (event >> 1) % 4;
        const finished = !!(event & 8);
        const updated = event & 16 ? 1 : i + 2;
        await store(db, String(owner), [
          {
            id: String(id),
            updated,
            mode: "solo",
            pos: { size: 9, moves: owner ? [0] : [40] },
            ...(finished && { resigned: 1 }),
          },
        ]);
        const before = model[owner].get(id) ?? 0;
        if (updated > Math.abs(before))
          model[owner].set(id, finished ? updated : -updated);
        for (const [player, rows] of model.entries()) {
          const report = await habits(db, String(player));
          const n = [...rows.values()].filter((v) => v > 0).length;
          assert.equal(report.games, n);
          assert.equal(report.patterns.length, n >= 3 ? 1 : 0);
          for (const pattern of report.patterns) {
            assert.equal(pattern.games, n);
            for (const example of pattern.examples) {
              assert.equal(example.played, player ? "A9" : "E5");
              assert.equal(rows.get(Number(example.id)), example.updated);
            }
          }
        }
      }
    },
  );
}

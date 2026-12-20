import { checkProperty, gen } from "@anomaly/tear/pbt";
import assert from "node:assert/strict";
import { placement } from "../src/placement";
import { vertex } from "../src/kata";
import bank from "../src/placement.json";

export function placementHistory(replay?: string) {
  return checkProperty(
    { name: "Adaptive placement", seed: 3129, maxRuns: 200, replay },
    gen.array(gen.int({ min: -1, max: 2 }), { minLength: 5, maxLength: 5 }),
    (picks) => {
      const answers: number[] = [];
      let hits = 0;
      for (const [round, pick] of picks.entries()) {
        const check = placement(answers);
        assert.equal(check.grade, null, "No rank before five answers");
        assert(check.pos);
        const row = bank.rounds[round][hits];
        const { moves, size } = check.pos;
        assert.equal(
          moves.map((m) => vertex(m, size)).join(" "),
          row.moves,
          "Difficulty follows previous answers",
        );
        const answer = check.choices[pick] ?? -1;
        answers.push(answer);
        const lead = row.lead as Record<string, number>;
        if (lead[vertex(answer, size)] === Math.max(...Object.values(lead)))
          hits++;
      }
      const result = placement(answers);
      assert.equal(
        result.grade,
        [25, 24, 21, 15, 8, 0][hits],
        "Only the highest KataGo lead scores",
      );
      assert.equal(result.pos, null);
    },
  );
}

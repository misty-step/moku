import { checkProperty, gen } from "@anomaly/tear/pbt";
import assert from "node:assert/strict";
import { replay } from "../src/go";
import { accept, resume, toggleGroup } from "../src/scoring";
import { finished } from "../src/study";
import type { Game } from "../src/types";

export function scoringHistory(replayToken?: string) {
  return checkProperty(
    { name: "Score agreement", seed: 620, maxRuns: 300, replay: replayToken },
    gen.array(gen.int({ min: 0, max: 5 }), { maxLength: 35 }),
    (actions) => {
      const moves = [1, 79, 2, 70];
      const game: Game = {
        id: "test",
        mode: "solo",
        scoring: true,
        updated: 1,
        pos: replay(9, [...moves, -1, -1]),
      };
      const proposal = [70, 79];
      let dead = proposal,
        black = false,
        white = true;
      for (const action of actions) {
        if (action === 4) {
          dead = proposal;
          black = false;
          white = true;
        } else if (action === 5) {
          const next = resume(game);
          assert.deepEqual(next.pos, replay(9, moves));
          assert(!finished(next));
        } else {
          dead = toggleGroup(game.pos, dead, [1, 2, 70, 79][action]);
          if (action < 2) black = !black;
          else white = !white;
        }
        assert.deepEqual(dead.slice().sort(), [
          ...(black ? [1, 2] : []),
          ...(white ? [70, 79] : []),
        ]);
        assert(!finished(game));
        assert.equal(
          finished(accept(game, dead, proposal)),
          !black && white,
          "Only the engine's count can finish",
        );
        const local: Game = { ...game, mode: "local" };
        assert(!finished(accept(local, dead, undefined)));
        assert.deepEqual(accept(local, dead, proposal).dead, dead);
        assert(finished(accept(local, dead, proposal)));
        assert(!finished(accept(game, dead, undefined)));
        assert(finished(accept(game, dead, null)));
      }
    },
  );
}

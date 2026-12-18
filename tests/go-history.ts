import { checkProperty, gen } from "@anomaly/tear/pbt";
import assert from "node:assert/strict";
import { initial, group, play, replay, score } from "../src/go";

export function goHistory(replayToken?: string) {
  return checkProperty(
    { seed: 3462, name: "Go history", maxRuns: 450, replay: replayToken },
    gen.array(
      gen.oneOf(
        gen.constant(-1),
        gen.int({ min: 0, max: 80 }),
        gen.int({ min: 0, max: 8 }),
        gen.int({ min: -2, max: 81 }),
      ),
      { maxLength: 100 },
    ),
    (history) => {
      let p = initial(9);
      let stops = 0;
      for (const move of history) {
        const previous = JSON.stringify(p);
        const q = play(p, move);
        assert.equal(JSON.stringify(p), previous);
        if (stops >= 2 || (move !== -1 && p.board[move] !== 0)) {
          assert.equal(q, null);
          continue;
        }
        if (move === -1) {
          assert(q);
          assert.deepEqual(q.board, p.board);
        }
        if (!q) continue;
        stops = move === -1 ? stops + 1 : 0;
        assert.equal(q.passes, stops, "Only consecutive passes count");
        assert.equal(q.turn + p.turn, 3);
        if (move !== -1) {
          assert.equal(q.board[move], p.turn);
          assert(!p.hashes.includes(q.board.join("")));
        }
        const played = q.moves.filter((x) => x >= 0).length;
        assert.equal(
          q.board.filter(Boolean).length + q.captures[0] + q.captures[1],
          played,
        );
        q.board.forEach((stone, i) => {
          if (stone) assert(group(q, i).liberties.length);
        });
        p = q;
      }
      const totals = score(p);
      assert(totals.black + totals.white <= 87.5);
      assert.deepEqual(replay(9, JSON.parse(JSON.stringify(p.moves))), p);
    },
  );
}

// Live check of the real engine behind a running Worker (npm run preview).
// Moku plays itself at two ranks; the games must be legal, must end by two
// passes, and the stronger rank must win as either colour.
import assert from "node:assert/strict";
import { replay, score } from "../src/go";
import { rankName } from "../src/rank";

const url = process.env.MOKU_TEST_URL || "http://127.0.0.1:8787";
const key = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
  b.toString(16).padStart(2, "0"),
).join("");
async function call<T>(path: string, data: object): Promise<T> {
  for (;;) {
    const response = await fetch(url + "/api/moku/" + path, {
      method: "POST",
      headers: { authorization: "Bearer " + key },
      body: JSON.stringify(data),
    });
    if (response.status === 429) {
      await new Promise((done) => setTimeout(done, 5000));
      continue;
    }
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()) as T;
  }
}
// `grade` is the player's own; Moku sits one stone above it.
const move = (moves: number[], grade: number) =>
  call<{ move: number }>("move", { size: 9, moves, grade });

async function game(black: number, white: number) {
  const moves: number[] = [];
  for (;;) {
    const { move: next } = await move(moves, moves.length % 2 ? white : black);
    moves.push(next);
    const pos = replay(9, moves);
    assert(pos, "Moku played an illegal move at " + moves.length);
    if (pos.passes === 2) return { moves, ...score(pos) };
    assert(moves.length < 300, "the game did not end");
  }
}

const strong = -3;
const weak = 26;
const names = `${rankName(strong - 1)} against ${rankName(weak - 1)}`;
const first = await game(strong, weak);
console.log(
  `${names}, stronger as Black: ${first.moves.length} moves, Black ${first.black} · White ${first.white}`,
);
assert(first.black > first.white);
const second = await game(weak, strong);
console.log(
  `${names}, stronger as White: ${second.moves.length} moves, Black ${second.black} · White ${second.white}`,
);
assert(second.white > second.black);

// A real reading: candidates with lines, an estimate and playouts behind it.
const read = await call<{
  winrate: number;
  visits: number;
  lines: { move: number; pv: number[] }[];
}>("ask", { size: 9, moves: first.moves.slice(0, 12) });
assert(read.visits >= 50 && read.lines.length > 0 && read.lines[0].pv.length);
assert(read.winrate >= 0 && read.winrate <= 1);
// The finished board is settled: after a pass, Moku passes too.
const settled = await move([...first.moves.slice(0, -1)], strong);
assert.equal(settled.move, -1);
console.log("PASS legal self-play to two passes, rank order and live reading");

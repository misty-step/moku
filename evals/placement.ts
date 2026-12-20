// Recheck the frozen placement readings with Moku's KataGo 1.19.0 image:
// docker build -t moku-katago container
// docker run --rm -p 127.0.0.1:18080:8080 moku-katago
// Once /health is ready: npx tsx evals/placement.ts > readings.json
//
// One equal search after each offered move, not the thin tail of a single
// search. Leads are points for Black. Search is stochastic; inspect changes
// in the winner rather than expecting the last decimal to reproduce.
import bank from "../src/placement.json";
import { point, query, type KataTurn } from "../src/kata";
import type { Size } from "../src/types";

const engine = process.env.KATAGO_URL ?? "http://127.0.0.1:18080";
for (const { size, prompt, moves, lead } of bank.rounds.flat()) {
  const values = lead as Record<string, number>;
  for (const move of Object.keys(lead)) {
    const history = (moves + " " + move)
      .trim()
      .split(" ")
      .map((v) => point(v, size));
    const response = await fetch(engine + "/analyze", {
      method: "POST",
      body: JSON.stringify(
        query(size as Size, history, {
          turns: [history.length],
          visits: bank.visits,
        }),
      ),
    });
    if (!response.ok) throw new Error(await response.text());
    const [turn] = (await response.json()) as KataTurn[];
    if (
      turn.rootInfo.visits < bank.visits ||
      !Number.isFinite(turn.rootInfo.scoreLead)
    )
      throw new Error("Missing reading: " + prompt);
    values[move] = Number(turn.rootInfo.scoreLead.toFixed(1));
  }
}
console.log(JSON.stringify(bank, null, 2));

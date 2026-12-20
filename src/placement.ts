import { replay } from "./go";
import { point } from "./kata";
import bank from "./placement.json";
import type { Position, Size } from "./types";

export type Placement =
  | {
      pos: Position;
      prompt: string;
      choices: number[];
      best: number;
      grade: null;
    }
  | { pos: null; prompt: ""; choices: []; best: -1; grade: number };

// Each round tests one skill, with a harder problem for each previous
// success. The estimate starts conservatively: even guessing at three
// choices gets ~1.7 right. Ranked games then refine it as usual.
const grades = [25, 24, 21, 15, 8, 0];

/** Replay only the chosen intersections (-1 means "not sure"). A partial
 * check never awards a grade. See evals/placement.ts for KataGo provenance. */
export function placement(answers: readonly number[]): Placement {
  let correct = 0;
  for (const [round, problems] of bank.rounds.entries()) {
    const { size, prompt, moves, lead } = problems[correct];
    const candidates = Object.entries(lead);
    const choices = candidates.map(([v]) => point(v, size));
    const best = point(
      candidates.reduce((a, b) => (a[1] > b[1] ? a : b))[0],
      size,
    );
    if (round === answers.length) {
      const history = moves ? moves.split(" ").map((v) => point(v, size)) : [];
      return {
        pos: replay(size as Size, history),
        prompt,
        choices,
        best,
        grade: null,
      };
    }
    const answer = answers[round];
    if (answer !== -1 && !choices.includes(answer))
      throw new RangeError("Not a placement choice");
    if (answer === best) correct++;
  }
  if (answers.length !== bank.rounds.length)
    throw new RangeError("Placement already complete");
  return {
    grade: grades[correct],
    pos: null,
    prompt: "",
    choices: [],
    best: -1,
  };
}

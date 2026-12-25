// One puzzle on the board: try a move, see why a tempting one fails, and play
// on through KataGo's own line once it is solved.
import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Check, Lightbulb, RotateCcw, X } from "lucide-react";
import { Board } from "./Board";
import { themeName, tierName, words, type Say } from "./bank";
import { Dock } from "./Dock";
import { startPuzzle } from "./library";
import { play } from "./go";
import type { Finish, StoneStyle } from "./materials";
import { track } from "./signals";
import { announce } from "./sound";
import { color, sizeLabel, type Puzzle } from "./study";
import { numbered, playLine } from "./teacher";
import { Icon, Moku } from "./ui";

/** How the table looks and whether it shows its letters: the same everywhere. */
export interface Table {
  finish: Finish;
  stones: StoneStyle;
  coordinates: boolean;
  toggleCoordinates: () => void;
}

const heading: Record<Say, string> = {
  task: "Your move",
  hint: "Hint",
  point: "The answer",
  wrong: "Not that one",
  illegal: "Can’t play there",
  trap: "That’s a trap",
  solved: "Solved",
};

export function PuzzleTable({
  puzzle,
  place,
  solved,
  solve,
  next,
  close,
  table,
}: {
  puzzle: Puzzle;
  /** Where it stands in the set: "12 of 45". */
  place?: string;
  /** Solved now or on an earlier visit. */
  solved: boolean;
  solve: (id: string) => void;
  next?: { label: string; act: () => void };
  close: { label: string; act: () => void };
  table: Table;
}) {
  const { start, verified: v } = puzzle;
  const [said, setSaid] = useState<{ say: Say; at: number }>({
    say: "task",
    at: -1,
  });
  // The sequence on the board, and how much of it has been played.
  const [line, setLine] = useState<number[]>([]);
  const [step, setStep] = useState(0);
  const [running, setRunning] = useState(false);
  const steps = useMemo(() => numbered(start, line), [start, line]);
  const shown = playLine(start, steps, step);
  const over = said.say === "trap" || said.say === "solved";

  function put(moves: number[], count: number) {
    setLine(moves);
    setStep(count);
    setRunning(false);
  }
  /** Play the rest of the line, a stone at a time. */
  function run(moves: number[]) {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    put(moves, still ? moves.length : 1);
    setRunning(!still && moves.length > 1);
  }
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => {
      announce(playLine(start, steps, step + 1).pos);
      setStep(step + 1);
      if (step + 1 >= steps.length) setRunning(false);
    }, 950);
    return () => clearTimeout(timer);
  }, [running, step, steps]);

  function move(i: number) {
    const after = play(start, i);
    if (!after) return setSaid({ say: "illegal", at: i });
    const trap = v?.traps.find((t) => t.line[0] === i);
    const correct = puzzle.targets.includes(i);
    if (v && !solved) startPuzzle(puzzle.id, v.theme, correct);
    if (correct) {
      announce(after);
      setSaid({ say: "solved", at: i });
      put(v?.line ?? [i], 1);
      if (!solved) track("puzzle_solved", { personal: !v });
      solve(puzzle.id);
    } else if (trap) {
      announce(after);
      setSaid({ say: "trap", at: i });
      run(trap.line);
    } else setSaid({ say: "wrong", at: i });
  }
  function retry() {
    put([], 0);
    setSaid({ say: "task", at: -1 });
  }

  const hinted = said.say === "hint" || said.say === "point";
  return (
    <section className="table puzzle" data-calm="" aria-label="Puzzle">
      <div className="across">
        <span className="companion">
          <Moku
            mood={
              said.say === "solved"
                ? "pleased"
                : said.say === "wrong" || said.say === "trap"
                  ? "rueful"
                  : "idle"
            }
          />
        </span>
        <div className="speech">
          <div className="byline">
            <strong>
              {puzzle.name ??
                `Puzzle ${puzzle.number} · ${color(start.turn)} to play`}
            </strong>
            {solved && (
              <span className="solved-badge">
                <Check /> Solved
              </span>
            )}
          </div>
          <span>
            {[
              place,
              sizeLabel(start.size),
              v && tierName(v.tier),
              v && themeName(v.theme),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        <Icon label={close.label} icon={X} act={close.act} />
      </div>
      <Board
        p={shown.pos}
        line={step > 1 || said.say === "trap" ? shown.line : undefined}
        move={move}
        finish={table.finish}
        stones={table.stones}
        locked={over}
        coordinates={table.coordinates}
        hint={said.say === "point" ? puzzle.targets[0] : undefined}
      />
      <div className="verdict" data-say={said.say} role="status">
        <strong>{heading[said.say]}</strong>
        <p>{words(puzzle, said.say, said.at)}</p>
        {over && (step > 1 || running) && (
          <small>
            KataGo’s line · move {step} of {line.length}
            {line[step - 1] < 0 && ` · ${color(steps[step - 1].color)} passes`}
          </small>
        )}
      </div>
      <Dock
        p={start}
        turn={color(start.turn)}
        over={over}
        captures={false}
        coordinates={table.coordinates}
        toggleCoordinates={table.toggleCoordinates}
      >
        {over ? (
          <>
            {line.length > 1 && (
              <button
                className="plain"
                disabled={running}
                onClick={() => run(line)}
              >
                <RotateCcw />
                {said.say === "trap" || step > 1 ? "Replay" : "What follows"}
              </button>
            )}
            {said.say === "trap" ? (
              <button className="primary" onClick={retry}>
                Try again
              </button>
            ) : (
              next && (
                <button className="primary" onClick={next.act}>
                  {next.label} <ArrowRight />
                </button>
              )
            )}
          </>
        ) : (
          <>
            <button
              className="plain tinted"
              disabled={said.say === "point"}
              onClick={() => {
                if (v && !solved) startPuzzle(puzzle.id, v.theme, false);
                setSaid({ say: hinted ? "point" : "hint", at: -1 });
              }}
            >
              <Lightbulb />
              {hinted ? "Show answer" : "Hint"}
            </button>
            {next && v && (
              <button className="plain" onClick={next.act}>
                Skip
              </button>
            )}
          </>
        )}
      </Dock>
    </section>
  );
}

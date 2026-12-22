import { useMemo } from "react";
import type { Finish } from "./materials";
import { finished, fromGame, starters, type Puzzle } from "./study";
import type { Game } from "./types";
import { Mini } from "./ui";

function Card({
  puzzle,
  finish,
  open,
}: {
  puzzle: Puzzle;
  finish: Finish;
  open: (l: Puzzle) => void;
}) {
  return (
    <button className="puzzle-card" onClick={() => open(puzzle)}>
      <Mini pos={puzzle.start} finish={finish} large />
      <span>
        <strong>{puzzle.name}</strong>
        <small>{puzzle.task}</small>
      </span>
    </button>
  );
}

export function Puzzles({
  games,
  finish,
  open,
}: {
  games: Game[];
  finish: Finish;
  open: (l: Puzzle) => void;
}) {
  const personal = useMemo(
    () =>
      games
        .filter(finished)
        .slice(0, 12)
        .map(fromGame)
        .filter((it): it is Puzzle => !!it),
    [games],
  );
  return (
    <section className="library" data-calm="">
      <h1>Puzzles</h1>
      <h3>Starter puzzles</h3>
      <div className="puzzle-grid">
        {starters.map((l) => (
          <Card key={l.name} puzzle={l} finish={finish} open={open} />
        ))}
      </div>
      <h3>From your games</h3>
      {personal.length > 0 ? (
        <div className="puzzle-grid">
          {personal.map((l, i) => (
            <Card key={i} puzzle={l} finish={finish} open={open} />
          ))}
        </div>
      ) : (
        <p>
          Finish a game with a chance to capture. You’ll find the position here
          to try again.
        </p>
      )}
    </section>
  );
}

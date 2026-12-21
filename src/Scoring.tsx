import { useEffect, useState } from "react";
import { Board, type Finish, type StoneStyle } from "./Board";
import { score } from "./go";
import { api } from "./online";
import {
  accept,
  agreed,
  resume,
  suggestedDead,
  toggleGroup,
  type Proposal,
} from "./scoring";
import { color, points } from "./study";
import { point } from "./teacher";
import type { Game } from "./types";

export function Scoring({
  game,
  commit,
  finish,
  stones,
  coordinates,
}: {
  game: Game;
  commit: (g: Game) => void;
  finish: Finish;
  stones: StoneStyle;
  coordinates: boolean;
}) {
  const { pos: p, mode } = game;
  const solo = mode === "solo";
  const [proposal, setProposal] = useState<Proposal>(undefined);
  const [dead, setDead] = useState<number[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    api<{ ownership: number[] }>("/moku/score", {
      data: { size: p.size, moves: p.moves },
      timeout: 30000,
      signal: controller.signal,
    })
      .then(({ ownership }) => {
        if (controller.signal.aborted) return;
        const marks = suggestedDead(p, ownership);
        setDead(marks);
        setProposal(marks);
      })
      .catch(() => {
        if (!controller.signal.aborted) setProposal(null);
      });
    return () => controller.abort();
  }, [p]);

  const loading = proposal === undefined;
  const mismatch = solo && proposal && !agreed(dead, proposal);
  const changed =
    mismatch &&
    (dead.find((i) => !proposal.includes(i)) ??
      proposal.find((i) => !dead.includes(i)));
  const { black, white, territory } = score(p, dead);
  const lost = (c: number) => dead.filter((i) => p.board[i] === c).length;
  return (
    <section className="table counting" data-calm="" aria-label="Scoring">
      <div className="count-heading">
        <h2>Scoring</h2>
        <strong aria-live="polite">
          {loading
            ? "Counting…"
            : color(black > white ? 1 : 2) +
              " leads by " +
              points(Math.abs(black - white))}
        </strong>
      </div>
      <Board
        p={p}
        finish={finish}
        stones={stones}
        coordinates={coordinates}
        locked={loading}
        marking
        dead={dead}
        territory={loading ? undefined : territory}
        move={(i) => setDead((prev) => toggleGroup(p, prev, i))}
      />
      <div className="count-details">
        <p className="count-key">
          Squares show territory. Crossed stones don’t count. White gets 6½ for
          playing second.
        </p>
        <table aria-label="Area score">
          <thead>
            <tr>
              <th>Area</th>
              <th>Stones</th>
              <th>Territory</th>
              <th title="Komi: White’s bonus for playing second">Bonus</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {[1, 2].map((c) => (
              <tr key={c}>
                <th scope="row">
                  <i className={"stone c" + c} />
                  {color(c)}
                </th>
                <td>
                  {loading
                    ? "–"
                    : p.board.filter((k) => k === c).length - lost(c)}
                </td>
                <td>
                  {loading ? "–" : territory.filter((k) => k === c).length}
                </td>
                <td>{c === 1 ? "–" : "+6.5"}</td>
                <td>{loading ? "–" : points(c === 1 ? black : white)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="dead-summary">
          {loading ? (
            "Checking groups…"
          ) : (
            <>
              Marked dead <b>Black {lost(1)}</b>
              <b>White {lost(2)}</b>
            </>
          )}
        </div>
        <p role="status">
          {loading
            ? "Moku is checking which stones are alive."
            : mismatch && typeof changed === "number"
              ? "Moku counts " +
                point(changed, p.size) +
                " as " +
                (proposal.includes(changed) ? "dead" : "alive") +
                ". Resume to play it out or restore Moku’s count."
              : proposal === null
                ? "Moku couldn’t check the stones. Tap dead groups to count by hand."
                : solo
                  ? "Moku’s count. Tap a stone to mark its group dead or alive."
                  : "Tap a group to change Moku’s count. Accept when you both agree."}
        </p>
        <div className="count-actions">
          <button className="tinted" onClick={() => commit(resume(game))}>
            Resume play
          </button>
          {mismatch ? (
            <button className="primary" onClick={() => setDead(proposal)}>
              Reset to Moku’s count
            </button>
          ) : (
            <button
              className="primary"
              disabled={loading}
              onClick={() => commit(accept(game, dead, proposal))}
            >
              Accept score
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

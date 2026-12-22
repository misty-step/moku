import { useEffect, useMemo, useState } from "react";
import { Board, type Flag } from "./Board";
import { point } from "./geometry";
import { group, score } from "./go";
import type { Look } from "./look";
import { api } from "./online";
import {
  accept,
  disputed,
  readChains,
  resume,
  toggleGroup,
  type Proposal,
} from "./scoring";
import { color, points } from "./study";
import type { Game, Position } from "./types";

/** One point for each group, so a player can find it: "C3 and G7". */
function groupNames(p: Position, stones: number[]) {
  const seen = new Set<number>();
  const names = stones.flatMap((i) => {
    if (seen.has(i)) return [];
    group(p, i).stones.forEach((j) => seen.add(j));
    return [point(i, p.size)];
  });
  return names.length > 2
    ? names.slice(0, 2).join(", ") + ` and ${names.length - 2} more`
    : names.join(" and ");
}

export function Scoring({
  game,
  commit,
  look,
  coordinates,
}: {
  game: Game;
  commit: (g: Game) => void;
  look: Look;
  coordinates: boolean;
}) {
  const { pos: p, mode } = game;
  const solo = mode === "solo";
  const [proposal, setProposal] = useState<Proposal>(undefined);
  const [unsure, setUnsure] = useState<number[]>([]);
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
        const chains = readChains(p, ownership);
        setDead(chains.dead);
        setUnsure(chains.unsure);
        setProposal(chains.dead);
      })
      .catch(() => {
        if (!controller.signal.aborted) setProposal(null);
      });
    return () => controller.abort();
  }, [p]);

  const loading = proposal === undefined;
  const changed = disputed(dead, proposal);
  const contested = solo && changed.length > 0;
  const open = unsure.filter((i) => !changed.includes(i));
  const flags = useMemo(
    () =>
      new Map<number, Flag>([
        ...unsure.map((i): [number, Flag] => [i, "unsure"]),
        ...disputed(dead, proposal).map((i): [number, Flag] => [i, "disputed"]),
      ]),
    [unsure, dead, proposal],
  );
  const { black, white, territory } = score(p, dead);
  const count = (cells: number[], c: number) =>
    cells.filter((k) => k === c).length;
  const lost = (c: number) => dead.filter((i) => p.board[i] === c).length;
  const shown = (n: number | string) => (loading ? "–" : n);

  const advice = loading
    ? "Moku is checking which stones are alive."
    : proposal === null
      ? "Moku couldn’t check the stones. Tap dead groups to count by hand."
      : contested
        ? `Disputed: Moku counts ${groupNames(p, changed)} as ${proposal.includes(changed[0]) ? "dead" : "alive"}. Resume to play it out, or go back to Moku’s count.`
        : open.length
          ? `Moku can’t settle ${groupNames(p, open)}, so ${solo ? "it counts as alive. Resume to play it out, or accept." : "you decide: tap to mark it dead, or resume and play it out."}`
          : solo
            ? "Moku’s count. Tap a stone to mark its group dead or alive."
            : changed.length
              ? "Changed from Moku’s count. Accept when you both agree."
              : "Tap a group to change Moku’s count. Accept when you both agree.";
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
        finish={look.finish}
        stones={look.stones}
        coordinates={coordinates}
        locked={loading}
        marking
        dead={dead}
        flags={flags}
        territory={loading ? undefined : territory}
        move={(i) => setDead((prev) => toggleGroup(p, prev, i))}
      />
      <div className="count-details">
        <ul className="count-key" aria-label="Marks on the board">
          <li>
            <i className="key-dead" /> Dead
          </li>
          <li>
            <i className="key-land" /> Territory
          </li>
          <li>
            <i className="key-unsure">?</i> Unsettled
          </li>
          <li>
            <i className="key-disputed" /> {solo ? "Disputed" : "Changed"}
          </li>
        </ul>
        <table aria-label="Area score">
          <thead>
            <tr>
              <th>Area</th>
              <th>Stones</th>
              <th>Territory</th>
              <th title="Komi: White’s points for playing second">Komi</th>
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
                <td>{shown(count(p.board, c) - lost(c))}</td>
                <td>{shown(count(territory, c))}</td>
                <td>{c === 1 ? "–" : "+" + points(p.komi ?? 6.5)}</td>
                <td>{shown(points(c === 1 ? black : white))}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="removed-stones">
          <div>
            <dt>Marked dead</dt>
            <dd>
              {shown(lost(1))} black · {shown(lost(2))} white
            </dd>
          </div>
          <div>
            <dt>Captured in play</dt>
            <dd>
              {p.captures[1]} black · {p.captures[0]} white
            </dd>
          </div>
        </dl>
        <p className="count-rule">
          Area count: living stones plus territory. Captures don’t add points;
          the space they leave does.
        </p>
        <p role="status">{advice}</p>
        <div className="count-actions">
          <button className="tinted" onClick={() => commit(resume(game))}>
            Resume play
          </button>
          {contested ? (
            <button className="primary" onClick={() => setDead(proposal!)}>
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

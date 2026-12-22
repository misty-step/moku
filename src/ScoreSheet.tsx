import { useMemo } from "react";
import { History } from "lucide-react";
import { point } from "./geometry";
import { komi, score } from "./go";
import { rankName, type Checkpoint } from "./rank";
import { counted, points, progress, result, sizeLabel, won } from "./study";
import { about } from "./teacher";
import type { Game } from "./types";
import { Row } from "./ui";

/** The final score: who won, how it adds up, and what is worth another look. */
export function ScoreSheet({
  game: g,
  games,
  seed,
  newGame,
  rematch,
  review,
  habits,
}: {
  game: Game;
  games: Game[];
  seed: Checkpoint | null;
  newGame: () => void;
  rematch?: () => void;
  review: (index?: number, withRead?: boolean) => void;
  habits: () => void;
}) {
  const p = g.pos;
  const solo = g.mode === "solo";
  const tally = score(p, g.dead);
  const standing = (c: number) =>
    p.board.filter((k, i) => k === c && !g.dead?.includes(i)).length;
  const [before, level] = useMemo(
    () => [
      progress(
        games.filter((x) => x.id !== g.id),
        seed,
      ),
      progress(games, seed),
    ],
    [games, g.id, seed],
  );
  return (
    <>
      <h3 className="verdict">
        {solo
          ? (won(g) ? "You win" : "Moku wins") +
            " by " +
            points(Math.abs(tally.black - tally.white))
          : result(g)}
      </h3>
      <div
        className="balance"
        role="img"
        aria-label={`Black ${points(tally.black)}, White ${points(tally.white)}`}
      >
        <i
          style={{
            width: (tally.black / (tally.black + tally.white)) * 100 + "%",
          }}
        />
      </div>
      <div className="actions">
        <button className="primary" onClick={newGame}>
          New game
        </button>
        {rematch && <button onClick={rematch}>Rematch</button>}
        <button onClick={() => review()}>Review</button>
      </div>
      <Row icon={History} label="Coach me on my habits" act={habits} />
      <table className="tally">
        <thead>
          <tr>
            <td />
            <th scope="col">
              <span className="stone c1" />
              {solo ? (g.side === 2 ? "Moku" : "You") : "Black"}
            </th>
            <th scope="col">
              <span className="stone c2" />
              {solo ? (g.side === 2 ? "You" : "Moku") : "White"}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Living stones</th>
            <td>{standing(1)}</td>
            <td>{standing(2)}</td>
          </tr>
          <tr>
            <th scope="row">Territory</th>
            <td>{tally.territory.filter((k) => k === 1).length}</td>
            <td>{tally.territory.filter((k) => k === 2).length}</td>
          </tr>
          <tr>
            <th scope="row">
              Komi <small>For playing second</small>
            </th>
            <td>–</td>
            <td>{points(p.komi ?? komi)}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td>{points(tally.black)}</td>
            <td>{points(tally.white)}</td>
          </tr>
        </tfoot>
      </table>
      <p>
        Area counting: each living stone and each surrounded point is worth one.
        {g.dead?.length
          ? ` ${g.dead.length} dead ${g.dead.length === 1 ? "stone was" : "stones were"} removed first.`
          : ""}{" "}
        Captures don’t add points; the space they leave does. Shared points
        count for no one.
      </p>
      {solo && (
        <p className="rank-line">
          {counted(g) ? (
            <>
              Your rank:{" "}
              <b>
                {before.games || seed ? rankName(before.grade) : "Unranked"}
              </b>{" "}
              → <b>{rankName(level.grade)}</b>
            </>
          ) : (
            `Too short to count toward your rank. A ${sizeLabel(p.size)} game counts from move ${p.size * 2}.`
          )}
        </p>
      )}
      {!!g.moments?.length && (
        <>
          <h3>Turning points</h3>
          {[...g.moments]
            .sort((a, b) => b.loss - a.loss)
            .slice(0, 3)
            .map((m) => (
              <Row
                key={m.ply}
                label={`Move ${m.ply + 1} · ${point(g.pos.moves[m.ply], p.size)}`}
                sub={`Lost ${about(m.loss)} · See the better move`}
                act={() => review(m.ply, true)}
              />
            ))}
        </>
      )}
    </>
  );
}

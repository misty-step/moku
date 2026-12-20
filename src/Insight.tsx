import { X } from "lucide-react";
import { Icon } from "./ui";
import { point } from "./teacher";
import type { Read } from "./types";

const letters = "ABC";
// A search never proves certainty, so the ends read as "under 1%" and "over 99%".
const percent = (n: number) =>
  n < 0.005 ? "<1%" : n > 0.995 ? ">99%" : Math.round(n * 100) + "%";
const half = (n: number) => {
  const r = Math.round(Math.abs(n) * 2) / 2;
  return (r % 1 ? Math.floor(r) + "½" : String(r)).replace(/^0½$/, "½");
};
const amount = (n: number) =>
  half(n) === "½"
    ? "half a point"
    : half(n) + (half(n) === "1" ? " point" : " points");
/** B+3½, W+2 or Even: who leads and by how many points. */
export const margin = (score: number) =>
  Math.abs(score) < 0.25 ? "Even" : (score > 0 ? "B+" : "W+") + half(score);

/** Moku's read of the position on the board: the engine's candidates, the line
 * behind each one and what it does to the score. Shown beside the board, never
 * over it. */
export function Insight({
  read,
  failed,
  size,
  mover,
  pick,
  choose,
  land,
  setLand,
  gloss,
  considering = false,
  retry,
  close,
}: {
  read?: Read;
  failed: boolean;
  size: number;
  mover: 1 | 2;
  pick: number;
  choose: (i: number) => void;
  land: boolean;
  setLand: (on: boolean) => void;
  gloss?: string | null;
  /** The coach is looking at this move and hasn't answered yet. */
  considering?: boolean;
  retry: () => void;
  close: () => void;
}) {
  const best = read?.lines[0];
  const chosen = read?.lines[pick] ?? best;
  const sign = mover === 1 ? 1 : -1;
  const behind = read?.game && best ? sign * (best.score - read.game.score) : 0;
  const winner = (lead: number) => (lead > 0 ? "Black" : "White");
  return (
    <aside
      className="insight"
      aria-label="Moku’s read"
      aria-busy={!read && !failed}
    >
      <header>
        <h3>Moku’s read</h3>
        <Icon label="Close Moku’s read" icon={X} act={close} />
      </header>
      {failed ? (
        <>
          <p>Moku can’t reach the engine right now.</p>
          <button className="plain tinted" onClick={retry}>
            Try again
          </button>
        </>
      ) : !read ? (
        <p className="reading">Reading the position…</p>
      ) : (
        <>
          <p className="lead">
            {Math.abs(read.score) < 0.25
              ? "The score is even."
              : `${read.score > 0 ? "Black" : "White"} leads by about ${amount(read.score)}.`}
          </p>
          <ol className="reads">
            {read.lines.map((l, i) => (
              <li key={i}>
                <button aria-pressed={i === pick} onClick={() => choose(i)}>
                  <b>{letters[i]}</b>
                  <strong>{point(l.move, size)}</strong>
                  <span>{margin(l.score)}</span>
                </button>
              </li>
            ))}
          </ol>
          {chosen && chosen.pv.length > 1 && (
            <p className="pv">
              <b>Line {letters[read.lines.indexOf(chosen)]}</b>{" "}
              {chosen.pv.map((m) => point(m, size)).join(" → ")}
            </p>
          )}
          {read.pass !== undefined && !read.game?.final && (
            <p className="played">
              Passing now would end the game as the board stands:{" "}
              {winner(read.pass)} would win by {half(read.pass)}.
            </p>
          )}
          {read.game?.final ? (
            <p className="played">
              In the game: <b>Pass</b>, which ended it.{" "}
              {winner(read.game.score)} won by {half(read.game.score)}. The
              lines are ways to play on.
            </p>
          ) : (
            read.game &&
            best && (
              <p className="played">
                {read.game.move === best.move ? (
                  <>
                    The game move, <b>{point(best.move, size)}</b>, was Moku’s
                    first choice.
                  </>
                ) : (
                  <>
                    In the game: <b>{point(read.game.move, size)}</b>,{" "}
                    {margin(read.game.score)}.{" "}
                    {behind >= 0.75
                      ? `That is about ${amount(behind)} behind A.`
                      : "That is as good as A."}
                  </>
                )}
              </p>
            )
          )}
          {gloss ? (
            <p className="gloss">{gloss}</p>
          ) : (
            considering && (
              <p className="gloss waiting">Moku is looking at this move…</p>
            )
          )}
          <footer>
            <button
              className="plain tinted"
              aria-pressed={land}
              onClick={() => setLand(!land)}
            >
              {land ? "Hide territory" : "Show territory"}
            </button>
            <details>
              <summary>Read by KataGo · {read.visits} playouts</summary>
              <p>
                KataGo explored {read.visits} continuations. The percentages
                estimate each side’s chances with strong play, not your personal
                odds. B+ and W+ show the estimated lead in points.
              </p>
              <div
                className="odds"
                role="img"
                aria-label={`Black ${percent(read.winrate)}, White ${percent(1 - read.winrate)}`}
              >
                <i style={{ width: read.winrate * 100 + "%" }} />
                <span>Black {percent(read.winrate)}</span>
                <span>White {percent(1 - read.winrate)}</span>
              </div>
              <p>
                Black’s chances by line:{" "}
                {read.lines
                  .map((l, i) => letters[i] + " " + percent(l.winrate))
                  .join(" · ")}
                {read.game &&
                  !read.game.final &&
                  " · Game " + percent(read.game.winrate)}
              </p>
              <a href="/docs/coach-eval-report">How Moku’s coach is tested</a>
            </details>
          </footer>
        </>
      )}
    </aside>
  );
}

// The puzzle list: the verified bank, filtered, and positions from your games.
// The open puzzle lives in the address (#puzzles/<id>), so Back returns here.
import { useEffect, useMemo, useState } from "react";
import { Check } from "lucide-react";
import {
  loadBank,
  themeName,
  themeOrder,
  tierName,
  tierOrder,
} from "./bank";
import { useSolved } from "./library";
import type { Finish } from "./materials";
import { PuzzleTable, type Table } from "./PuzzleTable";
import { color, finished, fromGame, sizeLabel, type Puzzle } from "./study";
import type { Game } from "./types";
import { Mini, Moku } from "./ui";

const facets = {
  tier: {
    label: "Rank",
    of: (p: Puzzle) => p.verified!.tier,
    name: tierName,
    order: tierOrder,
  },
  size: {
    label: "Board",
    of: (p: Puzzle) => String(p.start.size),
    name: (v: string) => sizeLabel(+v),
    order: (v: string) => +v,
  },
  theme: {
    label: "Theme",
    of: (p: Puzzle) => p.verified!.theme,
    name: themeName,
    order: themeOrder,
  },
};
type Facet = keyof typeof facets;
const keys = Object.keys(facets) as Facet[];
type Filter = Partial<Record<Facet, string>>;
const fits = (p: Puzzle, f: Filter, except?: Facet) =>
  keys.every((k) => k === except || !f[k] || facets[k].of(p) === f[k]);

const perPage = 24;
const number = (n: number) => n.toLocaleString("en");
const opened = () =>
  location.hash.startsWith("#puzzles/") ? location.hash.slice(9) : "";
const go = (id = "") => {
  location.hash = id ? "puzzles/" + id : "puzzles";
  window.scrollTo(0, 0);
};
function remembered(): Filter {
  try {
    return JSON.parse(localStorage.puzzleFilter || "{}");
  } catch {
    return {};
  }
}

function Card({
  puzzle,
  finish,
  solved,
}: {
  puzzle: Puzzle;
  finish: Finish;
  solved: boolean;
}) {
  const v = puzzle.verified;
  return (
    <button
      id={puzzle.id}
      className="puzzle-card"
      onClick={() => go(puzzle.id)}
    >
      <Mini pos={puzzle.start} finish={finish} large />
      <span>
        {v && <small>Puzzle {puzzle.number}</small>}
        <strong>{v ? puzzle.task : puzzle.name}</strong>
        <small>
          {v
            ? `${color(puzzle.start.turn)} to play · ${sizeLabel(puzzle.start.size)} · ${tierName(v.tier)}`
            : puzzle.task}
        </small>
        {solved && (
          <span className="solved-badge">
            <Check /> Solved
          </span>
        )}
      </span>
    </button>
  );
}

export function Puzzles({ games, table }: { games: Game[]; table: Table }) {
  const [bank, setBank] = useState<Puzzle[] | "failed">();
  const [open, setOpen] = useState(opened);
  const [kept, setFilter] = useState(remembered);
  const [mine, setMine] = useState(open.includes("game"));
  const [page, setPage] = useState(0);
  const { solved, solve } = useSolved();
  const personal = useMemo(
    () =>
      games
        .filter(finished)
        .slice(0, 12)
        .map(fromGame)
        .filter((it): it is Puzzle => !!it),
    [games],
  );
  const load = () => {
    setBank(undefined);
    loadBank().then(setBank, () => setBank("failed"));
  };
  useEffect(load, []);
  useEffect(() => {
    const heard = () => setOpen(opened());
    addEventListener("hashchange", heard);
    return () => removeEventListener("hashchange", heard);
  }, []);

  const all = Array.isArray(bank) ? bank : [];
  // A filter kept from an older bank may name a rank that is gone: let it go.
  const filter: Filter = Object.fromEntries(
    keys
      .filter((k) => all.some((p) => facets[k].of(p) === kept[k]))
      .map((k) => [k, kept[k]]),
  );
  const chosen = all.filter((p) => fits(p, filter));
  const count = (set: Puzzle[]) => set.filter((p) => solved.has(p.id)).length;
  function choose(next: Filter) {
    setFilter(next);
    setPage(0);
    localStorage.puzzleFilter = JSON.stringify(next);
  }
  // Back in the list, the puzzle you left is where your eye lands.
  const [left, setLeft] = useState("");
  useEffect(() => {
    if (!open) {
      document.getElementById(left)?.scrollIntoView({ block: "center" });
      return;
    }
    setLeft(open);
    const at = chosen.findIndex((p) => p.id === open);
    if (at >= 0) setPage(Math.floor(at / perPage));
  }, [open, bank]);

  const current = [...personal, ...all].find((p) => p.id === open);
  if (open && !current && !bank) return <p role="status">Setting the board…</p>;
  const set = (current ? !current.verified : open === "end-games")
    ? personal
    : !current || chosen.includes(current)
      ? chosen
      : all;
  if (current) {
    const at = set.indexOf(current);
    const following = set[at + 1];
    return (
      <PuzzleTable
        key={current.id}
        puzzle={current}
        place={set === all || set.length === all.length ? undefined : `${at + 1} of ${set.length}`}
        solved={solved.has(current.id)}
        solve={solve}
        next={{
          label: following ? "Next" : "Finish",
          act: () =>
            go(following?.id ?? (current.verified ? "end" : "end-games")),
        }}
        close={{
          label: "Back to puzzles",
          act: () => {
            setMine(!current.verified);
            go();
          },
        }}
        table={table}
      />
    );
  }
  if (open.startsWith("end") && set.length) {
    const done = count(set);
    const rest = set.find((p) => !solved.has(p.id));
    return (
      <section className="library set-end" data-calm="">
        <Moku mood={rest ? "idle" : "pleased"} />
        <h1>{rest ? "End of this set" : "Set complete"}</h1>
        <p>
          {rest
            ? `You’ve solved ${done} of these ${set.length} puzzles.`
            : `You’ve solved ${set.length === 1 ? "the only puzzle" : `all ${set.length} puzzles`} in this set.`}
        </p>
        <div className="actions">
          {rest && (
            <button className="primary" onClick={() => go(rest.id)}>
              Try an unsolved one
            </button>
          )}
          <button
            className={rest ? "plain tinted" : "primary"}
            onClick={() => go()}
          >
            Back to puzzles
          </button>
        </div>
      </section>
    );
  }

  const list = mine ? personal : chosen;
  const narrowed = keys.some((k) => filter[k]);
  const pages = Math.ceil(chosen.length / perPage);
  function turn(to: number) {
    setPage(to);
    document.querySelector(".puzzle-grid")?.scrollIntoView();
  }
  return (
    <section className="library" data-calm="">
      <header className="library-head">
        <h1>Puzzles</h1>
        {all.length > 0 && (
          <div className="solved-count">
            <span>
              <strong>{number(count(all))}</strong> of {number(all.length)} solved
            </span>
            <progress
              value={count(all)}
              max={all.length}
              aria-label="Puzzles solved"
            />
          </div>
        )}
      </header>
      <div className="choices" role="group" aria-label="Which puzzles">
        <button aria-pressed={!mine} onClick={() => setMine(false)}>
          Checked by KataGo
        </button>
        <button aria-pressed={mine} onClick={() => setMine(true)}>
          From your games
        </button>
      </div>
      {!mine && all.length > 0 && (
        <>
          <p>
            Easiest first. New to Go? Start with Beginner. The other ranks are
            KataGo’s estimate of who would find the move.
          </p>
          <div className="filters">
            {keys.map((k) => {
              const { label, of, name, order } = facets[k];
              const options = [...new Set(all.map(of))].sort(
                (a, b) => order(a) - order(b),
              );
              const pool = all.filter((p) => fits(p, filter, k));
              if (k === "tier")
                return (
                  <div key={k} className="ladder" role="group" aria-label={label}>
                    {["", ...options].map((v) => {
                      const n = v
                        ? pool.filter((p) => of(p) === v).length
                        : pool.length;
                      return (
                        <button
                          key={v}
                          aria-pressed={(filter[k] ?? "") === v}
                          disabled={!n && filter[k] !== v}
                          onClick={() =>
                            choose({ ...filter, [k]: v || undefined })
                          }
                        >
                          {v ? name(v).replace(" and up", "+") : "All ranks"}{" "}
                          <small>{number(n)}</small>
                        </button>
                      );
                    })}
                  </div>
                );
              return (
                <label key={k}>
                  {label}
                  <select
                    aria-label={label}
                    value={filter[k] ?? ""}
                    onChange={(e) =>
                      choose({ ...filter, [k]: e.target.value || undefined })
                    }
                  >
                    <option value="">All</option>
                    {options.map((v) => {
                      const n = pool.filter((p) => of(p) === v).length;
                      return (
                        <option key={v} value={v} disabled={!n}>
                          {name(v)} ({n})
                        </option>
                      );
                    })}
                  </select>
                </label>
              );
            })}
          </div>
          {narrowed && (
            <p className="matching" role="status">
              {chosen.length === 1 ? "1 puzzle" : chosen.length + " puzzles"} ·{" "}
              {count(chosen)} solved
              <button className="study-link" onClick={() => choose({})}>
                Clear filters
              </button>
            </p>
          )}
        </>
      )}
      {list.length > 0 ? (
        <div className="puzzle-grid">
          {(mine
            ? list
            : list.slice(page * perPage, (page + 1) * perPage)
          ).map((p) => (
            <Card
              key={p.id}
              puzzle={p}
              finish={table.finish}
              solved={solved.has(p.id)}
            />
          ))}
        </div>
      ) : mine ? (
        <p>
          Finish a game with a chance to capture. You’ll find the position here
          to try again.
        </p>
      ) : bank === "failed" ? (
        <p role="alert">
          The puzzles didn’t load.{" "}
          <button className="study-link" onClick={load}>
            Try again
          </button>
        </p>
      ) : !bank ? (
        <p role="status">Setting out the puzzles…</p>
      ) : (
        <p>No puzzles match. Clear the filters to see them all.</p>
      )}
      {!mine && pages > 1 && (
        <nav className="pager" aria-label="Pages of puzzles">
          <button
            className="plain tinted"
            disabled={!page}
            onClick={() => turn(page - 1)}
          >
            Previous
          </button>
          <span role="status">
            Page {page + 1} of {pages}
          </span>
          <button
            className="plain tinted"
            disabled={page + 1 >= pages}
            onClick={() => turn(page + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

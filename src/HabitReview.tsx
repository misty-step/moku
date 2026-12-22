import { useEffect, useState } from "react";
import { api } from "./online";
import { Row } from "./ui";
import type { HabitReport } from "./habits";
import { CoachingBudget } from "./CoachingBudget";
import type { useSync } from "./sync";
import type { Game } from "./types";

export function HabitReview({
  sync,
  games,
  show,
  account,
}: {
  sync: ReturnType<typeof useSync>;
  games: Game[];
  show: (game: Game, index: number) => void;
  account: () => void;
}) {
  const id = sync.me?.user?.id;
  const [report, setReport] = useState<HabitReport>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load(coach = false) {
    if (!id) return;
    setBusy(true);
    setError("");
    try {
      await sync.flush();
      const result = await api<HabitReport>("/me/habits", {
        headers: { "x-moku-account": id },
        data: coach ? {} : undefined,
        timeout: 40000,
      });
      setReport(result);
      if (result.coaching) sync.setCoaching(result.coaching);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t load your games.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
  }, [id]);
  if (!id)
    return (
      <>
        <p className="habit-intro">
          Sign in to find patterns in your own moves. Moku needs at least three
          finished games against Moku or a friend.
        </p>
        <button className="primary" onClick={account}>
          Go to Account
        </button>
      </>
    );
  return (
    <>
      {error && (
        <>
          <p role="alert">{error}</p>
          <button className="plain tinted" onClick={() => void load()}>
            Reload games
          </button>
        </>
      )}
      {!report && busy && <p role="status">Reading your games…</p>}
      {report &&
        (report.games < 3 ? (
          <>
            <h3 className="habit-intro">{report.games} of 3 games finished</h3>
            <p>
              Not enough games to spot a habit yet. Finish {3 - report.games}{" "}
              more {report.games === 2 ? "game" : "games"} against Moku or a
              friend. Pass &amp; Play doesn’t count because you share the board.
            </p>
          </>
        ) : (
          <>
            <p>
              From your {report.games} most recent finished games against Moku
              or friends.
            </p>
            {!report.patterns.length ? (
              <p>No repeated pattern found in these games yet.</p>
            ) : (
              <>
                {report.practice ? (
                  <div className="habit-focus">
                    <strong>Try this next</strong>
                    <p>{report.practice}</p>
                  </div>
                ) : (
                  <>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() => void load(true)}
                    >
                      {busy ? "Choosing a focus…" : "Coach me on my habits"}
                    </button>
                    <small className="cost">
                      One coaching reply · Examples are free
                    </small>
                    <CoachingBudget
                      coaching={sync.me?.coaching}
                      surface="insight"
                      signedIn
                      onAccount={account}
                    />
                  </>
                )}
                {report.notice && <p role="status">{report.notice}</p>}
                {report.patterns
                  .map((pattern, i) => ({ ...pattern, i }))
                  .sort(
                    (a, b) =>
                      Number(b.i === report.focus) -
                      Number(a.i === report.focus),
                  )
                  .map(({ title, games: count, examples, i }) => (
                    <section className="habit" key={title}>
                      <small>
                        {report.focus === i ? "Coach’s focus · " : ""}
                        {count} of {report.games} games
                      </small>
                      <h3>{title}</h3>
                      {examples.map((e) => {
                        const game = games.find(
                          (g) => g.id === e.id && g.updated === e.updated,
                        );
                        const label = `Move ${e.move} · ${e.played === "pass" ? "Pass" : e.played}`;
                        const sub = [
                          new Date(e.updated).toLocaleString(undefined, {
                            month: "short",
                            day: "numeric",
                            hour: "numeric",
                            minute: "2-digit",
                            second: "2-digit",
                          }),
                          `${e.size}×${e.size}`,
                          e.best &&
                            `A better move was worth about ${e.loss} points`,
                        ]
                          .filter(Boolean)
                          .join(" · ");
                        return game ? (
                          <Row
                            key={e.id}
                            label={label}
                            sub={sub}
                            act={() => show(game, e.move)}
                          />
                        ) : (
                          <p key={e.id}>
                            {label} · {sub}
                          </p>
                        );
                      })}
                    </section>
                  ))}
              </>
            )}
          </>
        ))}
    </>
  );
}

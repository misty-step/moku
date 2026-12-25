import { useMemo, useRef, useState } from "react";
import { ArrowRight, RotateCcw } from "lucide-react";
import { Board } from "./Board";
import { PassIcon } from "./BoardIcons";
import { point } from "./geometry";
import { play, refusal } from "./go";
import { useLook } from "./look";
import { ManaburnRoom } from "./ManaburnRoom";
import { readPosition } from "./positionLink";
import { announce, unlock } from "./sound";
import { color, sizeLabel } from "./study";
import type { Position, Size } from "./types";
import { Mark } from "./ui";

// Kept outside the library, account and engine lifecycle. Opening a link
// must never advance a waiting game, save a puzzle or ask for a reading.
export function PositionChallenge({
  token,
  leave,
}: {
  token: string;
  leave: (size?: Size) => void;
}) {
  const challenge = useMemo(() => readPosition(token), [token]);
  const look = useLook();
  const [answer, setAnswer] = useState<Position>();
  const [coach, setCoach] = useState(false);
  const [error, setError] = useState("");
  // Board plays on touch lift. The following synthetic click can hit a
  // newly revealed button under that finger, even though Board is gone.
  const fromBoard = useRef(false);
  const surface = { finish: look.finish, stones: look.stones };

  function branch(label: string, after: Position) {
    const move = after.moves.at(-1)!;
    const captured = after.captures[0] + after.captures[1];
    return (
      <figure>
        <figcaption>
          <span>{label}</span>
          <strong>{point(move, after.size)}</strong>
        </figcaption>
        <div inert>
          <Board
            {...surface}
            p={after}
            locked
            coordinates={false}
            move={() => {}}
          />
        </div>
        {!!captured && (
          <small>
            Captured {captured} {captured === 1 ? "stone" : "stones"}
          </small>
        )}
      </figure>
    );
  }

  function table({ p, played, best, ply }: NonNullable<typeof challenge>) {
    const name = color(p.turn);
    const candidate = answer?.moves.at(-1);
    const other = coach && best !== undefined ? best : played;
    const canCompare = best !== undefined && best !== played;
    function tryMove(i: number) {
      const after = play(p, i);
      if (!after) {
        setError(
          refusal(p, i) === "ko"
            ? "Ko. That would repeat the board. Try another point."
            : "No liberties there. Try another point.",
        );
        return;
      }
      unlock();
      announce(after);
      setAnswer(after);
      setError("");
    }
    return (
      <section
        data-calm=""
        className={answer ? "comparison" : "attempt"}
        onPointerDownCapture={(e) => {
          fromBoard.current =
            e.pointerType === "touch" &&
            !!(e.target as Element).closest(".board");
        }}
        onClickCapture={(e) => {
          if (fromBoard.current && e.detail) e.stopPropagation();
          fromBoard.current = false;
        }}
      >
        <header>
          <button onClick={() => leave()} aria-label="Moku home">
            <Mark /> Moku
          </button>
          <span>
            {sizeLabel(p.size)} · Move {ply + 1}
          </span>
        </header>
        {answer ? (
          <>
            <h1 aria-live="polite">
              {candidate === played
                ? candidate === -1
                  ? "You both passed"
                  : "You both played " + point(played, p.size)
                : candidate === best
                  ? "You matched KataGo"
                  : "Two ways to play"}
            </h1>
            <div className="branches">
              {branch("Your move", answer)}
              {branch(coach ? "KataGo" : "Game move", play(p, other)!)}
            </div>
            <div className="compare-choice">
              {best !== undefined &&
                (canCompare ? (
                  <button
                    className="tinted"
                    aria-pressed={coach}
                    onClick={() => setCoach(!coach)}
                  >
                    {coach ? "Show game move" : "Compare with KataGo"} ·{" "}
                    {point(coach ? played : best, p.size)}
                  </button>
                ) : (
                  <span>KataGo also chose {point(best, p.size)}.</span>
                ))}
            </div>
            <footer>
              <button
                className="plain"
                onClick={() => {
                  setAnswer(undefined);
                  setCoach(false);
                }}
              >
                <RotateCcw /> Try again
              </button>
              <button className="primary" onClick={() => leave(p.size)}>
                Play a full game <ArrowRight />
              </button>
            </footer>
          </>
        ) : (
          <>
            <h1>
              <span className={"stone c" + p.turn} />
              {name} to play
            </h1>
            <Board
              {...surface}
              p={p}
              move={tryMove}
              locked={false}
              coordinates={localStorage.coords !== "off"}
            />
            <footer>
              <p role="status">
                {error || "Play one move to see what happened in the game."}
              </p>
              <button className="tinted" onClick={() => tryMove(-1)}>
                <PassIcon /> Pass
              </button>
            </footer>
          </>
        )}
      </section>
    );
  }
  return (
    <>
      <ManaburnRoom
        active={look.room === "manaburn"}
        paused
        themePref={look.theme}
      />
      <main className="challenge">
        {challenge ? (
          table(challenge)
        ) : (
          <section data-calm="">
            <Mark />
            <h1>This position can’t be opened</h1>
            <p>Ask your friend to share a fresh link.</p>
            <button className="primary" onClick={() => leave()}>
              Open Moku
            </button>
          </section>
        )}
      </main>
    </>
  );
}

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Board } from "./Board";
import type { Finish, StoneStyle } from "./materials";
import { Icon } from "./ui";
import { placement } from "./placement";
import { point } from "./geometry";
import { rankName, opponent } from "./rank";
import "./study-tools.css";

export const rankLabel = "Find my rank (~20s)";

export function RankCheck({
  finish,
  stones,
  place,
  close,
  play,
}: {
  finish: Finish;
  stones: StoneStyle;
  place: (grade: number) => void;
  close: () => void;
  play: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  const [answers, setAnswers] = useState<number[]>([]);
  const [review, setReview] = useState(0);
  const { grade } = placement(answers);
  const index = grade === null ? answers.length : review;
  const question = placement(answers.slice(0, index));
  if (!question.pos) return null;
  const { pos, choices, prompt, best } = question;
  const marks = new Map(choices.map((v, i) => [v, "ABC"[i]]));
  const answer = (i: number) => {
    if (grade !== null || (i !== -1 && !marks.has(i))) return;
    const next = [...answers, i];
    setAnswers(next);
    const result = placement(next);
    if (result.grade !== null) place(result.grade);
  };
  return (
    <dialog
      className="rank-check"
      ref={ref}
      aria-label="Find my rank"
      onCancel={close}
    >
      <header>
        <strong>Find my rank</strong>
        <small>Free · Checked by KataGo</small>
        <Icon label="Close" icon={X} act={close} />
      </header>
      <div className="rank-layout">
        <Board
          key={index}
          p={pos}
          finish={finish}
          stones={stones}
          move={answer}
          locked={grade !== null}
          coordinates
          marks={marks}
          onlyMarks
        />
        <section aria-live="polite">
          {grade === null ? (
            <>
              <div className="rank-steps" aria-hidden>
                {[0, 1, 2, 3, 4].map((i) => (
                  <i key={i} data-active={index >= i} />
                ))}
              </div>
              <small>Position {index + 1} of 5 · Black to play</small>
              <h2>{prompt}</h2>
              <p>Pick a letter on the board or below.</p>
              <div className="rank-options">
                {choices.map((v, i) => (
                  <button key={i} onClick={() => answer(v)}>
                    <b>{"ABC"[i]}</b>
                    {point(v, pos.size)}
                  </button>
                ))}
              </div>
              <button className="plain" onClick={() => answer(-1)}>
                Not sure
              </button>
              <p className="rank-fine">
                Finish all five to set your rank and Moku’s strength. No time
                limit.
              </p>
            </>
          ) : (
            <>
              <small>Your starting rank</small>
              <h2>{rankName(grade)}</h2>
              <p>
                Moku now plays at {rankName(opponent(grade))}, one step
                stronger. Your games will fine-tune your rank.
              </p>
              <button className="primary" onClick={play}>
                Play with Moku
              </button>
              <div className="rank-review">
                <strong>Compare your moves</strong>
                <div className="choices">
                  {answers.map((a, i) => (
                    <button
                      key={i}
                      aria-pressed={i === index}
                      onClick={() => setReview(i)}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <p>{prompt}</p>
                <b>
                  You:{" "}
                  {answers[index] === -1
                    ? "Not sure"
                    : marks.get(answers[index])}{" "}
                  · KataGo: {marks.get(best)} ({point(best, pos.size)})
                </b>
              </div>
            </>
          )}
        </section>
      </div>
    </dialog>
  );
}

import { useEffect, useRef, useState } from "react";
import type { CoachingStatus } from "./billing";
import type { Comparison } from "./branch";
import type { Position, Read } from "./types";
import { ApiError, api } from "./online";
import { point } from "./geometry";
import { rulesOf } from "./go";

export type Exchange = Comparison & { question: string };
export type Thread = {
  history: Exchange[];
  active?: Exchange;
  pending?: string;
  error?: string;
  errorCode?: string;
};
export type Action =
  | { type: "ask"; question: string }
  | { type: "answer"; answer: Comparison }
  | { type: "fail"; error: string; code?: string }
  | { type: "show"; item?: Exchange };
export function update(thread: Thread, action: Action): Thread {
  const { history, active, pending } = thread;
  switch (action.type) {
    case "ask":
      return { history, active, pending: action.question };
    case "fail":
      return {
        history,
        active,
        error: action.error,
        ...(action.code ? { errorCode: action.code } : {}),
      };
    case "show":
      return { history, active: action.item };
    case "answer": {
      if (!pending) return thread;
      const item = { question: pending, ...action.answer };
      return { history: [item, ...history], active: item };
    }
  }
}

export function useDiscussion(
  key: string,
  p: Position,
  base: Read | undefined,
  pick: number,
  choose: (n: number) => void,
  onCoaching: (coaching: CoachingStatus) => void,
  game: Position,
  dead?: number[],
) {
  const [thread, setThread] = useState<Thread>({ history: [] });
  const [reviewing, setReviewing] = useState(false);
  const [summary, setSummary] = useState("");
  const generation = useRef(0);
  useEffect(() => {
    setThread({ history: [] });
    setSummary("");
    setReviewing(false);
    return () => {
      generation.current++;
    };
  }, [key]);
  const { active } = thread;
  const read =
    base && active
      ? {
          ...base,
          lines: active.lines,
          visits: active.lines.reduce((n, l) => n + l.visits, 0),
          game: undefined,
          pass: undefined,
        }
      : base;
  const show = (item?: Exchange) => {
    generation.current++;
    setSummary("");
    setReviewing(false);
    choose(0);
    setThread(update(thread, { type: "show", item }));
  };
  async function ask(question: string, force?: number[], review = false) {
    if (!base || !read || !question.trim() || thread.pending) return;
    const generationAtStart = ++generation.current;
    setSummary("");
    setReviewing(review);
    const waiting = update(thread, { type: "ask", question });
    setThread(waiting);
    try {
      const answer = await api<Comparison & { coaching?: CoachingStatus }>(
        "/moku/follow",
        {
          data: review
            ? {
                gameSoFar: true,
                dead,
                size: game.size,
                moves: game.moves,
                ...rulesOf(game),
              }
            : {
                size: p.size,
                moves: p.moves,
                ...rulesOf(p),
                played: base.game?.move,
                recommended: base.lines[0].move,
                selected: (read.lines[pick] ?? read.lines[0]).pv.slice(0, 8),
                question,
                direct: force?.map((i) => point(i, p.size)),
                previous: active?.question,
              },
          timeout: review ? 115000 : 90000,
        },
      );
      if (generationAtStart !== generation.current) return;
      if (answer.coaching) onCoaching(answer.coaching);
      choose(0);
      if (review) {
        setThread(update(waiting, { type: "show" }));
        setSummary(answer.text ?? "");
      } else setThread(update(waiting, { type: "answer", answer }));
    } catch (e) {
      if (generationAtStart !== generation.current) return;
      if (e instanceof ApiError && e.coaching) onCoaching(e.coaching);
      setThread(
        update(waiting, {
          type: "fail",
          error: (e as Error).message,
          code: e instanceof ApiError ? e.code : undefined,
        }),
      );
    } finally {
      if (generationAtStart === generation.current) setReviewing(false);
    }
  }
  const review = () => ask("Coach me on the game so far", undefined, true);
  return {
    thread,
    show,
    ask,
    read,
    base,
    summary,
    review,
    reviewing,
    moves: game.moves.length,
  };
}
export type Dialogue = ReturnType<typeof useDiscussion>;

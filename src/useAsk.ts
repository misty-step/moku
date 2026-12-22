// Ask Moku: the engine's read of the position on the board, the line being
// played out, and the coach's words as they arrive.
import { useEffect, useMemo, useState } from "react";
import type { CoachingStatus } from "./billing";
import { useDiscussion } from "./dialogue";
import { score } from "./go";
import {
  ask,
  stepOverlay,
  streamGloss,
  type StreamDoneMeta,
  type Voice,
} from "./teacher";
import type { Game, Position, Read } from "./types";

/** The coach's words about one position, or why there are none. */
interface Gloss {
  text: string;
  done: boolean;
  status?: string;
  notice?: { code?: string; text: string };
}

/** A player who asked is owed an answer, even when the coach has no words. */
function unsaid(meta?: StreamDoneMeta) {
  if (meta?.notice) return { code: meta.code, text: meta.notice };
  if (meta?.why === "ungrounded")
    return {
      code: "unverified",
      text: "The coach’s wording didn’t match KataGo’s line, so here is the line by itself.",
    };
  const lost =
    !meta || meta.why === "unreachable" || meta.why?.startsWith("answered ");
  return {
    text: lost
      ? "Moku’s coach can’t be reached right now. KataGo’s read above still stands."
      : "Moku has nothing to add to KataGo’s read here.",
  };
}

export function useAsk({
  game: g,
  p,
  next,
  reviewing,
  mainLine,
  voice,
  level,
  who,
  coached,
  coaching,
  onCoaching,
}: {
  game: Game;
  /** The position on the board, which may be an earlier one in review. */
  p: Position;
  /** The move the game continued with from there, if it did. */
  next?: number;
  reviewing: boolean;
  /** Reviewing the game itself, with no variation played. */
  mainLine: boolean;
  voice: Voice;
  level?: number;
  /** Whose words these are: lessons never cross from an account to a guest. */
  who: string;
  coached: boolean;
  coaching?: CoachingStatus;
  onCoaching: (coaching: CoachingStatus) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [pick, setPick] = useState(0);
  const [land, setLand] = useState(false);
  const [varStep, setVarStep] = useState(0);
  const [varPlaying, setVarPlaying] = useState(false);
  const [asked, setAsked] = useState(0);
  // A point named in the read lights up on the board, and the other way round.
  const [namedPoint, setNamedPoint] = useState<number | null>(null);
  const [boardPoint, setBoardPoint] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  const [reads, setReads] = useState<Record<string, Read | "failed">>({});
  const [glosses, setGlosses] = useState<Record<string, Gloss>>({});

  const key = p.size + ":" + p.moves.join(".") + ":" + (next ?? "");
  const current = asking ? reads[key] : undefined;
  let read = current && current !== "failed" ? current : undefined;
  if (read?.game?.final && g.dead && mainLine) {
    const { black, white } = score(g.pos, g.dead);
    read = {
      ...read,
      game: {
        ...read.game,
        score: black - white,
        winrate: black > white ? 1 : 0,
      },
    };
  }

  // Ask Moku follows the position on the board while it is open.
  useEffect(() => {
    setPick(0);
    if (!asking || p.passes === 2 || reads[key]) return;
    let live = true;
    const timer = setTimeout(
      () =>
        ask(p, next).then(
          (r) => live && setReads((all) => ({ ...all, [key]: r })),
          () => live && setReads((all) => ({ ...all, [key]: "failed" })),
        ),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [asking, key, reads[key] === undefined]);
  // Stream coach commentary inside Ask Moku — both for a reviewed game move
  // ("See why" / Review) and for an explicit live hint ("Ask Moku for a hint").
  const isReviewGloss = !!(read?.game && !read.game.final);
  const told =
    who + ":" + g.id + ":" + key + ":" + (isReviewGloss ? voice : "hint");
  useEffect(() => {
    const best = read?.lines[0];
    if (!asking || !read || !best || !coached) return;
    if (isReviewGloss) {
      if (voice === "silent" || read.game!.move === best.move) return;
    } else if (read.game?.final || p.passes >= 2) {
      return;
    }
    const existing = glosses[told];
    if (existing?.done) return;
    const played = isReviewGloss ? read.game!.move : undefined;
    const ctrl = new AbortController();
    const delay = reviewing ? 220 : 0;
    const timer = setTimeout(() => {
      setGlosses((all) => ({
        ...all,
        [told]: {
          text: "",
          done: false,
          status: "Looking at the top moves…",
        },
      }));
      void streamGloss(
        p,
        {
          played,
          voice: isReviewGloss && voice === "key" ? "key" : "coach",
          game: g.id,
          level,
        },
        {
          signal: ctrl.signal,
          onStatus: (_phase, label) =>
            setGlosses((all) => {
              const cur = all[told];
              return cur && !cur.done
                ? { ...all, [told]: { ...cur, status: label } }
                : all;
            }),
          onDelta: (chunk) =>
            setGlosses((all) => {
              const cur = all[told];
              return {
                ...all,
                [told]: {
                  text: (cur?.text ?? "") + chunk,
                  done: false,
                  status: cur?.status,
                },
              };
            }),
          onDone: (finalText, meta) => {
            if (ctrl.signal.aborted) return;
            if (meta?.coaching) onCoaching(meta.coaching);
            setGlosses((all) => ({
              ...all,
              [told]: {
                text: finalText ?? "",
                done: true,
                notice: finalText ? undefined : unsaid(meta),
              },
            }));
          },
        },
      );
    }, delay);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [asking, read, told, isReviewGloss, coached, voice]);
  // Interactive variation playback: animate move-by-move (1 -> 2 -> 3) when a
  // reading arrives or the player picks another candidate.
  const dialogue = useDiscussion(
    g.id + ":" + key + ":" + asking + ":" + who,
    p,
    read,
    pick,
    (n) => {
      setPick(n);
      setLand(false);
    },
    onCoaching,
    g.pos,
    g.dead,
  );
  const variation = dialogue.read;
  const overview = dialogue.reviewing || !!dialogue.summary;
  const playback = useMemo(
    () => (variation ? stepOverlay(variation, pick, p, varStep) : null),
    [variation, pick, p, varStep],
  );
  const totalSteps = playback?.steps.length ?? 0;
  useEffect(() => {
    setNamedPoint(null);
    setBoardPoint(null);
    setPinned(null);
    if (!asking || !variation || overview) {
      setVarStep(0);
      setVarPlaying(false);
      return;
    }
    const chosen = variation.lines[pick] ?? variation.lines[0];
    const len = chosen
      ? Math.min((chosen.pv.length ? chosen.pv : [chosen.move]).length, 8)
      : 0;
    if (!len) {
      setVarStep(0);
      setVarPlaying(false);
      return;
    }
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    // A hint names one move on a still board; the line plays when asked.
    if (!reviewing && !dialogue.thread.active) {
      setVarStep(0);
      setVarPlaying(false);
    } else if (reduced) {
      setVarStep(len);
      setVarPlaying(false);
    } else {
      setVarStep(1);
      setVarPlaying(len > 1);
    }
  }, [asking, key, pick, !!variation, dialogue.thread.active, overview]);
  useEffect(() => {
    if (!varPlaying || !asking || totalSteps <= 1) return;
    if (varStep >= totalSteps) {
      setVarPlaying(false);
      return;
    }
    const id = setTimeout(
      () => {
        setVarStep((s) => {
          const nextStep = Math.min(totalSteps, s + 1);
          if (nextStep >= totalSteps) setVarPlaying(false);
          return nextStep;
        });
      },
      dialogue.thread.active ? 1050 : 650,
    );
    return () => clearTimeout(id);
  }, [varPlaying, varStep, totalSteps, asking, dialogue.thread.active]);
  const step = (n: number) => {
    setVarPlaying(false);
    setVarStep(Math.max(0, Math.min(totalSteps, n)));
  };
  const togglePlay = () => {
    if (varPlaying) {
      setVarPlaying(false);
      return;
    }
    if (!totalSteps) return;
    if (varStep >= totalSteps || varStep === 0) {
      setVarStep(1);
      setVarPlaying(totalSteps > 1);
    } else {
      setVarPlaying(true);
    }
  };
  const select = (idx: number) => {
    setPinned((cur) => (cur === idx ? null : idx));
    const found = playback?.steps.find((s) => s.move === idx);
    if (found) step(found.num);
  };

  const gloss = glosses[told];
  const spent = coaching?.plan === "free" && !coaching.freeRemaining;
  const expected =
    !!read?.lines.length &&
    !read.game?.final &&
    (!isReviewGloss ||
      (voice !== "silent" && read.game!.move !== read.lines[0].move));
  function close() {
    setAsking(false);
    setLand(false);
  }
  return {
    asking,
    close,
    /** Open or close the read of the position on the board. */
    toggle() {
      setAsking(!asking);
      setLand(false);
    },
    /** Put the hint itself back on show, from wherever the player has got to. */
    again() {
      dialogue.show();
      step(0);
      setPinned(null);
      setAsked(asked + 1);
    },
    /** The board shows stones nobody has played: it must not take a move. */
    exploring:
      !!dialogue.thread.active || (asking && !reviewing && varStep > 0),
    /** Keep the read open, or closed, while the position changes. */
    keep: setAsking,
    dialogue,
    /** The coach has words on show. */
    speaking: dialogue.thread.active
      ? !!dialogue.thread.active.text
      : !!dialogue.summary || (asking && !!gloss?.text),
    /** The player is waiting for the coach, not just for the engine. */
    thinking:
      !!dialogue.thread.pending ||
      (asking &&
        coached &&
        p.passes < 2 &&
        current !== "failed" &&
        !spent &&
        (!read || (gloss ? !gloss.text && !gloss.done : expected))),
    /** What the read draws on the board. */
    board: asking
      ? {
          p: playback?.boardPos ?? p,
          marks:
            overview && !varStep
              ? undefined
              : !reviewing && !dialogue.thread.active && !varStep
                ? new Map(
                    [...(playback?.marks ?? [])].filter(
                      ([, letter]) => letter === "ABC"[pick],
                    ),
                  )
                : playback?.marks,
          line: playback?.line,
          owner: land ? read?.ownership : undefined,
          focusPoint: namedPoint ?? pinned,
          onHoverPoint: setBoardPoint,
        }
      : { p },
    /** Everything the panel beside the board shows and can do. */
    panel: {
      dialogue,
      read: variation,
      failed: current === "failed",
      size: p.size,
      position: p,
      mover: p.turn,
      pick,
      choose: setPick,
      land,
      setLand,
      gloss,
      coaching,
      steps: playback?.steps ?? [],
      step: varStep,
      playing: varPlaying,
      onStep: step,
      onTogglePlay: togglePlay,
      activePoint: boardPoint ?? namedPoint ?? pinned,
      onHoverPoint: setNamedPoint,
      onSelectPoint: select,
      retry: () => setReads(({ [key]: _, ...rest }) => rest),
      close,
    },
    /** Remount the panel for a new position, or a hint asked for again. */
    key: key + ":" + asked,
  };
}
export type AskMoku = ReturnType<typeof useAsk>;

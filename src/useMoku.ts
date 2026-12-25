// Moku across the board: its reply to your move, waking a cold engine, and the
// remark it may volunteer afterwards. A remark never holds up play.
import { useEffect, useRef, useState } from "react";
import { PassiveRequest } from "./coachState";
import { play, replay } from "./go";
import { isKeyMoment } from "./kata";
import type { CoachingStatus } from "./billing";
import { checkedMove } from "./skills";
import { finished } from "./study";
import { gloss, reply, wake, worthNoting, type Voice } from "./teacher";
import type { Game, Verdict } from "./types";

/** What Moku last said, the verdict behind it and the position it belongs to. */
interface Remark {
  text: string;
  verdict: Verdict;
  game: string;
  at: number;
}

export function useMoku({
  game: g,
  thinking,
  paused,
  listening,
  grade,
  level,
  voice,
  coached,
  commit,
  onCoaching,
}: {
  game: Game;
  /** It is Moku's turn in the game on the board. */
  thinking: boolean;
  paused: boolean;
  /** The player is looking at the live board, not reviewing or asking. */
  listening: boolean;
  grade: number;
  /** The player's own level, once there is evidence for one. */
  level?: number;
  voice: Voice;
  coached: boolean;
  commit: (game: Game) => void;
  onCoaching: (coaching: CoachingStatus) => void;
}) {
  const [drowsy, setDrowsy] = useState(false);
  const [stall, setStall] = useState<"waking" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [said, setSaid] = useState<Remark | null>(null);
  const [check, setCheck] = useState<{ game: Game; verdict: Verdict } | null>(
    null,
  );
  const [weighing, setWeighing] = useState(false);
  const passive = useRef(new PassiveRequest());
  const eager = voice === "coach" || voice === "key";

  // Moku sleeps while a cold engine starts; look again until it is awake.
  async function rouse() {
    for (let tries = 0; tries < 45; tries++) {
      const woke = await wake();
      if (!woke || woke.ready) break;
      setDrowsy(true);
      await new Promise((later) => setTimeout(later, 2000));
    }
    setDrowsy(false);
  }

  // Moku's turn: the engine chooses the move and judges the one before it.
  useEffect(() => {
    if (!thinking || paused || stall === "failed") return;
    let live = true;
    const began = Date.now();
    const slow = setTimeout(() => live && setStall("waking"), 3500);
    reply(g.pos, grade).then(
      async ({ move, you }) => {
        // Keep a human beat even when the engine answers at once.
        await new Promise((r) => setTimeout(r, 650 - (Date.now() - began)));
        if (!live) return;
        const pos = play(g.pos, move) ?? play(g.pos, -1)!;
        const earlier = g.moments?.filter((m) => !you || m.ply < you.ply);
        const moments =
          you && worthNoting(you)
            ? [
                ...(earlier ?? []),
                {
                  ply: you.ply,
                  best: you.best.move,
                  loss: you.loss,
                  drop: you.drop,
                },
              ]
            : earlier;
        setStall(null);
        setSaid(null);
        const checks = you ? checkedMove(g, you) : g.checks;
        const game = { ...g, pos, moments, checks, updated: Date.now() };
        commit(game);
        if (
          you &&
          pos.passes < 2 &&
          !finished(game) &&
          coached &&
          (voice === "coach" || (voice === "key" && isKeyMoment(you)))
        )
          setCheck({ game, verdict: you });
      },
      () => live && setStall("failed"),
    );
    return () => {
      live = false;
      clearTimeout(slow);
    };
  }, [g, thinking, paused, grade, attempt, stall === "failed", voice, coached]);

  useEffect(() => {
    if (!check) return;
    if (check.game !== g || !listening || !eager) {
      setCheck(null);
      return;
    }
    const { verdict } = check;
    const request = passive.current.start();
    const timer = setTimeout(() => request.current() && setWeighing(true), 250);
    void gloss(
      replay(g.pos.size, g.pos.moves.slice(0, verdict.ply), g.pos),
      verdict.played,
      { voice, game: g.id, grade, level },
      request.signal,
    )
      .then(({ text, coaching }) => {
        if (!request.current()) return;
        if (coaching) onCoaching(coaching);
        if (text)
          setSaid({ text, verdict, game: g.id, at: g.pos.moves.length });
      })
      .catch(() => {
        /* Keep play available if the coach goes offline. */
      })
      .finally(() => {
        clearTimeout(timer);
        if (request.current()) {
          setWeighing(false);
          setCheck(null);
        }
      });
    return () => {
      clearTimeout(timer);
      passive.current.cancel();
      setWeighing(false);
      setCheck(null);
    };
  }, [check, g, voice, listening]);

  return {
    drowsy,
    stall,
    /** Moku is deciding whether the last move deserves a word. */
    weighing,
    remark:
      listening &&
      eager &&
      said?.game === g.id &&
      said.at === g.pos.moves.length
        ? said
        : null,
    rouse,
    /** Forget a stalled reply, as when the board changes. */
    settle: () => setStall(null),
    retry() {
      setStall(null);
      setAttempt((n) => n + 1);
    },
  };
}

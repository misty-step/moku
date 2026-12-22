import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  QrCode,
  Lightbulb,
  LoaderCircle,
  Maximize,
  MessageCircle,
  MessageCircleDashed,
  MessageCircleMore,
  MessageCircleOff,
  Minimize,
  Plus,
  ScanEye,
  UserRound,
  UserRoundCheck,
  Users,
  X,
} from "lucide-react";
import "@misty-step/manaburn/manaburn.css";
import "./board.css";
import "./style.css";
import "./scoring.css";
import "./dialogue.css";
import "./budget.css";
import "./landscape.css";
import { Account, Keys } from "./Account";
import { Board } from "./Board";
import { coachState, playVoice } from "./coachState";
import { Dock, EndActions, LookButton, PlayActions } from "./Dock";
import { Games } from "./Games";
import { point } from "./geometry";
import { play, refusal, replay, rulesOf, score } from "./go";
import { HabitReview } from "./HabitReview";
import { Insight } from "./Insight";
import { Learn } from "./Learn";
import { LegalLinks } from "./LegalLinks";
import { useLibrary } from "./library";
import { Materials, stored, useLook } from "./look";
import { ManaburnRoom } from "./ManaburnRoom";
import { createGame, joinGame, sendMove } from "./online";
import { Puzzles } from "./Puzzles";
import { Rail, type Space } from "./Rail";
import { opponent, rankName } from "./rank";
import { RankCheck } from "./RankCheck";
import { ScoreSheet } from "./ScoreSheet";
import { Scoring } from "./Scoring";
import {
  evenSetup,
  Invite,
  Join,
  NewGame,
  Profile,
  Rules,
  VoiceSheet,
  type Setup,
} from "./Sheets";
import { Share } from "./Share";
import { cue } from "./tactics";
import { track } from "./signals";
import { sound, unlock } from "./sound";
import {
  color,
  counted,
  finished,
  fresh,
  gameName,
  points,
  progress,
  result,
  sizeLabel,
  starters,
  timeLeft,
  won,
  yours,
  type Puzzle,
} from "./study";
import { useSync } from "./sync";
import { about, voices, type Voice } from "./teacher";
import type { Game, Position, Size } from "./types";
import { Drawer, Icon, Moku, RankBadge, Row, type Mood } from "./ui";
import { useAsk } from "./useAsk";
import { useMoku } from "./useMoku";
import { useWork } from "./work";

const panelTitle = {
  placement: "Find my rank",
  habits: "Your habits",
  settings: "Settings",
  games: "Games",
  new: "New game",
  invite: "Invite a friend",
  join: "Join a game",
  rules: "How to play",
  resign: "Resign game?",
  score: "Final score",
  profile: "Your progress",
  voice: "Moku’s voice",
  account: "Account",
  keys: "Personal API keys",
  share: "Scan to play me",
};
type Panel = keyof typeof panelTitle;
/** Where the Back button of a nested sheet leads. */
const parent: Partial<Record<Panel, Panel>> = {
  invite: "new",
  join: "new",
  keys: "account",
  rules: "settings",
  profile: "settings",
  voice: "settings",
  account: "settings",
};

function announce(p: Position) {
  if (!p.moves.length) return;
  const i = p.moves.at(-1)!;
  let taken = 0;
  if (i >= 0) {
    const before = p.hashes.at(-2);
    if (before)
      for (const [j, c] of p.board.entries())
        if (!c && before[j] !== "0") taken++;
  }
  sound(
    p.passes === 2
      ? "count"
      : i === -1
        ? "pass"
        : p.turn === 2
          ? "black"
          : "white",
    taken,
  );
}

// An emailed sign-in link or Stripe Checkout redirect lands back here: on
// Account, saying how it went. Read once, then removed from the address bar.
const arrived = (() => {
  const query = new URLSearchParams(location.search);
  const signIn = query.has("signed-in")
    ? "in"
    : query.has("sign-in-failed") || query.has("error")
      ? "failed"
      : "";
  const pro = query.get("pro") || "";
  const sessionId = query.get("session_id") || "";
  // A scanned or shared invite opens straight into the game.
  const join = query.get("join") || "";
  if (signIn || pro || join) history.replaceState(null, "", location.pathname);
  return { signIn, pro, sessionId, join };
})();
const here = (): Space =>
  location.hash === "#learn"
    ? "learn"
    : location.hash === "#puzzles"
      ? "puzzles"
      : "play";

function App() {
  const [space, setSpace] = useState(here);
  const [coordinates, showCoordinates] = useState(
    localStorage.coords !== "off",
  );
  const { games, game: g, select, save, merge, warning } = useLibrary();
  const sync = useSync(games, merge);
  const synced = !!sync.me?.user;
  const [panel, setPanel] = useState<Panel | null>(
    arrived.signIn || arrived.pro ? "account" : null,
  );
  const sheet = panel === "games" || panel === "settings";
  const look = useLook();
  const work = useWork({
    notice:
      arrived.pro === "canceled"
        ? "Checkout canceled. Your free Go studio is unchanged."
        : arrived.pro === "managed"
          ? "Back from Stripe."
          : "",
    error:
      arrived.signIn === "failed"
        ? "That sign-in link has expired or was already used. Ask for a new one."
        : "",
  });
  const { notice, say } = work;
  const [preference, setVoice] = useState<Voice>(() =>
    stored(
      "playVoice",
      voices.map((v) => v.id),
      "quiet",
    ),
  );
  const coaching = sync.me?.coaching;
  const voice = playVoice(preference, coaching);
  const [full, setFull] = useState(false);
  const [size, setSize] = useState<Size>(g.pos.size);
  const [setup, setSetup] = useState<Setup>(evenSetup);
  const [knows, setKnows] = useState(false);
  const [review, setReview] = useState<{
    index: number;
    branch: number[];
  } | null>(null);
  const [lesson, setLesson] = useState<Puzzle | null>(null);
  const [answer, setAnswer] = useState<number | null>(null);
  const [hint, setHint] = useState<{ move: number; reason: string } | null>(
    null,
  );
  const [, setClock] = useState(0);
  const level = useMemo(() => progress(games, sync.seed), [games, sync.seed]);
  const known = level.games > 0 || !!sync.seed;
  const rank = known ? rankName(level.grade) : "Unranked";

  // The position on the board: a puzzle, a point in the review, or the game.
  const p = useMemo(() => {
    if (lesson)
      return answer === null ? lesson.start : play(lesson.start, answer)!;
    if (review)
      return replay(
        g.pos.size,
        [...g.pos.moves.slice(0, review.index), ...review.branch],
        g.pos,
      );
    return g.pos;
  }, [lesson, answer, review, g.pos]);
  const done = finished(g);
  const end = !lesson && !review && done;
  const pending = g.online && !g.online.joined && !done;
  const solo = g.mode === "solo";
  /** The player's colour against Moku. */
  const side = g.side ?? 1;
  const engineThinking =
    !review && !lesson && !done && !g.scoring && solo && g.pos.turn !== side;
  const locked = !!(
    work.busy ||
    p.passes === 2 ||
    (lesson
      ? answer !== null
      : !review && (done || engineThinking || (g.online && !yours(g))))
  );
  const mainLine = !!review && !review.branch.length;
  // The move the game itself continued with, when reviewing the main line.
  const next =
    mainLine && review.index < g.pos.moves.length
      ? g.pos.moves[review.index]
      : undefined;

  const ask = useAsk({
    game: g,
    p,
    next,
    reviewing: !!review,
    mainLine,
    puzzle: !!lesson,
    voice,
    level: known ? level.grade : undefined,
    who: synced ? "account" : "guest",
    coached: !!sync.me?.coach,
    coaching,
    onCoaching: sync.setCoaching,
  });
  const reading = ask.asking && !lesson && p.passes < 2;
  const moku = useMoku({
    game: g,
    thinking: engineThinking,
    paused: panel === "placement",
    listening: !review && !lesson && !ask.asking && space === "play",
    grade: level.grade,
    level: known ? level.grade : undefined,
    voice,
    coached: !!sync.me?.coach,
    commit,
    onCoaching: sync.setCoaching,
  });

  function open(which: Panel | null) {
    setPanel(which);
    work.clear();
  }
  /** Clear the table: back to the game as it stands. */
  function reset() {
    setLesson(null);
    setAnswer(null);
    setHint(null);
    setReview(null);
    ask.close();
    open(null);
  }
  function visit(next: Space) {
    reset();
    if (here() !== next) location.hash = next;
    setSpace(next);
    window.scrollTo(0, 0);
  }
  function switchTo(game: Game) {
    visit("play");
    select(game.id);
    setSize(game.pos.size);
    moku.settle();
  }
  const newGame = (mode: "solo" | "local", size: Size, rules = setup) =>
    start(
      fresh(mode, size, {
        handicap: rules.handicap,
        komi: rules.komi,
        side: rules.side,
      }),
    );
  const invite = (mode: "live" | "correspondence", size: Size, rules = setup) =>
    void work.run(async () => {
      const game = await createGame(mode, size, {
        ...rulesOf(rules),
        color: rules.side,
      });
      start(game);
      setPanel("share");
    });
  function start(game: Game) {
    save(game);
    switchTo(game);
    track("game_started", { mode: game.mode, size: game.pos.size });
    if (game.mode === "solo") void moku.rouse();
  }
  // The same opponent on the same board, at once.
  const same: Setup = {
    side: g.online?.me ?? side,
    handicap: g.pos.handicap ?? 0,
    komi: g.pos.komi ?? 6.5,
  };
  const rematch = g.online
    ? () => invite(g.mode as "live" | "correspondence", g.pos.size, same)
    : () => newGame(solo ? "solo" : "local", g.pos.size, same);
  /** Save a game, noting the moment it finishes. */
  function commit(game: Game) {
    if (!g.scoring && game.pos.passes === 2 && !game.online)
      game = { ...game, scoring: true };
    if (!finished(g) && finished(game))
      track("game_finished", {
        mode: game.mode,
        size: game.pos.size,
        moves: game.pos.moves.length,
        won: game.mode === "solo" ? won(game) : undefined,
        rank: counted(game)
          ? rankName(
              progress(
                [...games.filter((x) => x.id !== game.id), game],
                sync.seed,
              ).grade,
            )
          : undefined,
      });
    save(game);
  }
  function analyze(index = g.pos.moves.length, withRead = false) {
    if (!review) track("review_opened", { size: g.pos.size });
    const keep = ask.asking || withRead;
    visit("play");
    setReview({ index, branch: [] });
    ask.keep(keep);
  }
  function puzzle(l: Puzzle) {
    visit("play");
    setLesson(l);
  }
  const connect = (table: () => Promise<Game>) =>
    void work.run(async () => start(await table()));

  /** Play in the game itself; puzzles and variations never reach it. */
  async function playOn(after: Position, i: number) {
    if (g.online) {
      await work.run(async () => commit(await sendMove(g, i)));
      return;
    }
    ask.close();
    commit({ ...g, pos: after, updated: Date.now() });
  }
  async function move(i: number) {
    if (locked) return;
    setHint(null);
    work.clear();
    const after = play(p, i);
    if (!after) {
      say(
        refusal(p, i) === "ko"
          ? "Ko: you can’t take that stone back yet. Play somewhere else first."
          : "No liberties: a stone there would have nowhere to breathe, so it can’t be played.",
      );
    } else if (lesson) {
      if (lesson.targets.includes(i)) {
        setAnswer(i);
        announce(after);
        track("puzzle_solved", { personal: !starters.includes(lesson) });
      } else say("Not quite. " + lesson.lesson);
    } else if (review) {
      setReview({ ...review, branch: [...review.branch, i] });
      announce(after);
    } else await playOn(after, i);
  }
  /** You give up against Moku whoever's turn it is; at a shared board, the
   * player to move does. */
  const loser = solo ? side : (g.online?.me ?? g.pos.turn);
  async function resign() {
    if (work.busy || done) return;
    open(null);
    if (g.online)
      await work.run(async () => commit(await sendMove(g, "resign")));
    else commit({ ...g, resigned: loser, updated: Date.now() });
  }
  function undo() {
    if (review) {
      setReview({ ...review, branch: review.branch.slice(0, -1) });
    } else {
      const moves = p.moves.slice(0, solo && p.turn === side ? -2 : -1);
      save({
        ...g,
        pos: replay(p.size, moves, p),
        moments: g.moments?.filter((m) => m.ply < moves.length),
        updated: Date.now(),
      });
      moku.settle();
      ask.close();
    }
    setHint(null);
    work.clear();
  }
  function askMoku() {
    work.clear();
    if (!ask.asking) track("moku_asked", { size: p.size, review: !!review });
    ask.toggle();
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      say("Fullscreen isn’t available in this browser.");
    }
  }

  useEffect(() => {
    if (!arrived.join) return;
    void work.run(async () => {
      try {
        start(await joinGame(arrived.join));
      } catch (e) {
        setPanel("join");
        throw e;
      }
    });
  }, []);
  // The friend has arrived: put the code away and show the board.
  useEffect(() => {
    if (panel === "share" && g.online?.joined) setPanel(null);
  }, [panel, g.online?.joined]);
  useEffect(() => {
    const back = () => {
      setSpace(here());
      open(null);
    };
    window.addEventListener("hashchange", back);
    return () => window.removeEventListener("hashchange", back);
  }, []);
  useEffect(() => {
    track("app_opened", {
      voice,
      board: look.finish,
      room: look.room,
      stones: look.stones,
      account: synced ? "synced" : "guest",
    });
    if (solo && !done) void moku.rouse();
    const screen = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", screen);
    document.addEventListener("pointerdown", unlock);
    document.addEventListener("keydown", unlock);
    return () => {
      document.removeEventListener("fullscreenchange", screen);
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, []);
  useEffect(() => {
    if (!games.some((x) => x.online && !finished(x))) return;
    const id = setInterval(() => setClock((c) => c + 1), 1000);
    return () => clearInterval(id);
  }, [games]);
  useEffect(() => {
    if (!synced) return;
    if (arrived.pro === "managed") {
      void sync.refreshPlan().catch(work.fail);
      return;
    }
    if (arrived.pro !== "welcome") return;
    if (arrived.sessionId) {
      void sync.confirmCheckout(arrived.sessionId).then(
        (ok) => {
          if (ok) say("Your coaching plan is active.");
        },
        () => {},
      );
    } else {
      void sync.refresh().catch(() => {});
    }
  }, [synced]);
  // A stone placed in the game on the board is heard, whoever placed it.
  const prev = useRef(g);
  useEffect(() => {
    if (
      prev.current.id === g.id &&
      g.pos.moves.length > prev.current.pos.moves.length &&
      !review &&
      !lesson
    ) {
      announce(g.pos);
      setHint(null);
    }
    prev.current = g;
  }, [g]);

  const finalDead =
    !lesson && p.passes === 2 && (!review || mainLine) ? g.dead : undefined;
  const tally = score(p, finalDead);
  const turnText =
    lesson && answer !== null
      ? "Solved"
      : lesson || review || g.mode === "local"
        ? end
          ? "Final"
          : color(p.turn)
        : end
          ? "Final"
          : g.online
            ? yours(g)
              ? "Your turn"
              : pending
                ? "Waiting"
                : "Their turn"
            : engineThinking
              ? "Moku"
              : "Your turn";
  const thread = ask.dialogue.thread;
  // Free, rule-based warnings about captures, atari and ko. Silent hides them.
  const alert =
    !lesson && !review && !end && p.passes < 2 && (!solo || voice !== "silent")
      ? cue(p, solo ? side : null)
      : null;
  const passedBack = solo && p.moves.at(-2) === -1 && p.moves.at(-1)! >= 0;
  const passedNow = solo && p.moves.at(-1) === -1 && p.turn !== side;
  const remark = moku.remark;
  const moment = review && g.moments?.find((m) => m.ply === review.index);
  const best =
    ask.asking && !thread.active ? ask.panel.read?.lines[0] : undefined;
  // Moku's own voice. Empty unless there is something to say.
  const speech =
    !solo || lesson || review || end
      ? ""
      : moku.stall === "failed"
        ? "I can’t reach my engine right now."
        : engineThinking
          ? moku.stall === "waking"
            ? "Settling in at the board. One moment."
            : passedNow
              ? "You passed. Let me think about passing too."
              : ""
          : remark
            ? remark.text
            : voice === "silent"
              ? ""
              : passedBack && p.turn === side
                ? `You passed, and I played ${point(p.moves.at(-1)!, p.size)}. Pass again when you’re ready to count.`
                : !known && p.moves.length === (side === 2 ? 1 : 0)
                  ? `You’re ${color(side)}. Tap any point to begin.`
                  : p.passes === 1
                    ? "I pass. Pass too and we’ll count the board."
                    : "";
  // Plain status for everything that isn't Moku talking.
  const status = thread.active
    ? "Practice · Game unchanged"
    : lesson
      ? answer === null
        ? lesson.task
        : "Solved. " + lesson.lesson
      : review
        ? review.branch.length
          ? "Variation · " +
            review.branch.length +
            (review.branch.length === 1 ? " move" : " moves")
          : moment && next !== undefined
            ? // Only the read on screen names a better move.
              !best
              ? `${point(next, p.size)} cost ${about(moment.loss)} · Ask Moku for a better move.`
              : best.move === next
                ? `${point(next, p.size)} is KataGo’s first choice here.`
                : `${point(next, p.size)} cost ${about(moment.loss)} · KataGo’s choice: ${point(best.move, p.size)}`
            : p.passes === 2
              ? "Step back to explore another move."
              : "Place a stone to try a variation."
        : warning ||
          (end
            ? g.resigned
              ? "Resignation"
              : g.online?.timeout
                ? "Time expired"
                : "Black " +
                  points(tally.black) +
                  " · White " +
                  points(tally.white)
            : g.online
              ? pending
                ? "Waiting for your friend to join."
                : (p.passes ? "Passed · " : "") +
                  "You’re " +
                  color(g.online.me) +
                  " · " +
                  timeLeft(g)
              : solo
                ? (alert?.text ?? "")
                : p.passes
                  ? color(3 - p.turn) + " passed. Pass again to count."
                  : alert?.text || color(p.turn) + " to play.");
  const line = thread.active
    ? ""
    : (!panel && work.error) || notice || hint?.reason || speech;
  const title = lesson
    ? lesson.name
    : review
      ? "Review"
      : end
        ? result(g).split(" · ")[0]
        : gameName(g);
  const mood: Mood =
    (moku.drowsy && solo && !end) || (moku.stall === "waking" && engineThinking)
      ? "asleep"
      : engineThinking
        ? "thinking"
        : end && solo
          ? won(g)
            ? "rueful"
            : "pleased"
          : lesson && answer !== null
            ? "pleased"
            : lesson && notice.startsWith("Not quite.")
              ? "rueful"
              : voice === "silent"
                ? "asleep"
                : "idle";
  const voiceName = voices.find((v) => v.id === voice)!.name;
  // Only a visible coach remark counts; the welcome and engine status do not.
  const voiceState =
    reading && !ask.panel.read && !ask.panel.failed
      ? "Reading…"
      : coachState(
          voice,
          moku.weighing || ask.thinking,
          ask.speaking || (!thread.active && !!remark && line === remark.text),
        );
  const VoiceIcon =
    voiceState === "Thinking…" || voiceState === "Reading…"
      ? LoaderCircle
      : voiceState === "Coaching"
        ? MessageCircleMore
        : voice === "silent"
          ? MessageCircleOff
          : MessageCircleDashed;
  const findRank = () => {
    setKnows(false);
    open("placement");
  };
  const knowRank = () => {
    setKnows(true);
    open("placement");
  };
  const friend = () => open("invite");
  const habits = () => open("habits");
  const accountNote = synced
    ? "Signed in · your games follow you"
    : "Guest · saved in this browser only";

  // The one action opposite the title.
  let across: ReactNode;
  if (done && !lesson)
    across = (
      <button className="primary next-game" onClick={() => open("new")}>
        <Plus /> New game
      </button>
    );
  else if (lesson || review)
    across = (
      <Icon
        label={review ? "Close review" : "Exit puzzle"}
        icon={X}
        act={reset}
      />
    );
  else if (pending)
    across = (
      <button className="quiet copy" onClick={() => open("share")}>
        <QrCode /> Invite
      </button>
    );
  else if (solo && moku.stall === "failed")
    across = (
      <button className="quiet" onClick={moku.retry}>
        Try again
      </button>
    );
  else if (remark && remark.verdict.loss > 0 && !engineThinking)
    across = (
      <button
        className="quiet"
        onClick={() => analyze(remark.verdict.ply, true)}
      >
        See why <ChevronRight />
      </button>
    );
  else
    across = (
      <button
        className="quiet"
        aria-label={"New game, " + sizeLabel(p.size) + " board"}
        onClick={() => open("new")}
      >
        {sizeLabel(p.size)} <ChevronDown />
      </button>
    );

  const table = (
    <section
      className={
        "table" + (lesson ? " puzzle" : "") + (reading ? " with-insight" : "")
      }
      data-calm=""
    >
      <div className="across">
        {solo || lesson || review ? (
          <button
            className="companion"
            aria-label={"Moku’s voice: " + voiceName}
            title={"Moku’s voice: " + voiceName}
            onClick={() => open("voice")}
          >
            <Moku mood={mood} />
          </button>
        ) : (
          <Users />
        )}
        <div className="speech" aria-live="polite" aria-atomic="true">
          <div className="byline">
            <strong>{title}</strong>
            {!end && !lesson && (ask.asking || (solo && !review)) && (
              <>
                {solo && !review && <RankBadge grade={opponent(level.grade)} />}
                <small
                  key={voiceState}
                  className={
                    "voice-state" + (voiceState === "Coaching" ? " active" : "")
                  }
                  title={"Moku’s voice: " + voiceName}
                >
                  <VoiceIcon /> {voiceState}
                </small>
              </>
            )}
          </div>
          {line ? (
            <>
              <span className="says" key={line}>
                {line}
              </span>
              {alert?.text && <span className="cue">{alert.text}</span>}
            </>
          ) : status ? (
            <span className={alert?.text === status ? "cue" : undefined}>
              {status}
            </span>
          ) : null}
          {solo &&
            !review &&
            !lesson &&
            !ask.asking &&
            p.moves.length <= (side === 2 ? 1 : 0) &&
            !end && (
              <div className="starts">
                {!known && (
                  <>
                    <button className="study-link" onClick={findRank}>
                      Find my rank
                      <span className="wide-label">&nbsp;(~20s)</span>
                      <ChevronRight />
                    </button>
                    <button className="study-link" onClick={knowRank}>
                      I know my rank
                      <ChevronRight />
                    </button>
                  </>
                )}
                <button className="study-link" onClick={friend}>
                  Play a friend · Join
                  <ChevronRight />
                </button>
              </div>
            )}
          {(end || (done && review)) && !ask.asking && (
            <button className="study-link" onClick={habits}>
              Your habits
              <ChevronRight />
            </button>
          )}
        </div>
        {across}
      </div>
      <Board
        {...ask.board}
        move={move}
        finish={look.finish}
        stones={look.stones}
        locked={locked || !!thread.active}
        coordinates={coordinates}
        dead={finalDead}
        territory={p.passes === 2 ? tally.territory : undefined}
        hint={hint?.move}
        atari={alert?.atari}
      />
      {review && (
        <div className="scrubber">
          <Icon label="Beginning" icon={ChevronsLeft} act={() => analyze(0)} />
          <Icon
            label="Previous move"
            icon={ChevronLeft}
            disabled={!review.index && !review.branch.length}
            act={() =>
              review.branch.length ? undo() : analyze(review.index - 1)
            }
          />
          <div className="track">
            <input
              type="range"
              min={0}
              max={g.pos.moves.length}
              value={review.index}
              aria-label="Review move"
              onChange={(e) => analyze(+e.target.value)}
            />
            {g.moments?.map((m) => (
              <i
                key={m.ply}
                className={m.loss >= 6 || m.drop >= 0.18 ? "big" : ""}
                style={{
                  left: `calc(8px + (100% - 16px) * ${m.ply / Math.max(1, g.pos.moves.length)})`,
                }}
              />
            ))}
          </div>
          <Icon
            label="Next move"
            icon={ChevronRight}
            disabled={review.index === g.pos.moves.length}
            act={() => analyze(review.index + 1)}
          />
          <Icon
            label="Latest move"
            icon={ChevronsRight}
            act={() => analyze()}
          />
        </div>
      )}
      <Dock
        p={p}
        turn={turnText}
        note={
          lesson
            ? undefined
            : solo && !review && !end && p.passes === 1 && !engineThinking
              ? "Moku passed"
              : "Move " + p.moves.length
        }
        over={end}
        captures={!lesson && !review}
        coordinates={coordinates}
        toggleCoordinates={() => {
          localStorage.coords = coordinates ? "off" : "on";
          showCoordinates(!coordinates);
        }}
      >
        {lesson ? (
          answer === null ? (
            <Icon
              icon={Lightbulb}
              label="Hint"
              act={() => {
                work.clear();
                setHint({ move: lesson.targets[0], reason: lesson.lesson });
              }}
            />
          ) : (
            <button
              className="primary"
              onClick={() =>
                puzzle(
                  starters[(starters.indexOf(lesson) + 1) % starters.length],
                )
              }
            >
              Next
            </button>
          )
        ) : review ? (
          <>
            {review.branch.length > 0 && (
              <button className="plain" onClick={() => analyze(review.index)}>
                Reset
              </button>
            )}
            <button
              className="plain tinted"
              aria-pressed={ask.asking}
              onClick={askMoku}
              disabled={p.passes === 2}
            >
              <Lightbulb />
              Ask Moku
            </button>
            <button className="plain" onClick={reset}>
              Done
            </button>
          </>
        ) : end ? (
          <EndActions
            score={
              g.resigned || g.online?.timeout ? undefined : () => open("score")
            }
            review={() => analyze()}
            rematch={rematch}
          />
        ) : (
          <>
            <LookButton look={look} />
            <PlayActions
              p={p}
              locked={locked}
              undo={g.online ? undefined : undo}
              pass={() => void move(-1)}
              ask={solo ? askMoku : undefined}
              review={() => analyze()}
              findRank={findRank}
              habits={habits}
              newGame={() => open("new")}
              friend={friend}
              resign={work.busy || pending ? undefined : () => open("resign")}
            />
          </>
        )}
      </Dock>
      {reading && (
        <Insight
          key={ask.key}
          {...ask.panel}
          hinting={!review}
          onOpenAccount={() => open("account")}
        />
      )}
    </section>
  );

  const back = panel && parent[panel];
  return (
    <>
      <ManaburnRoom
        active={look.room === "manaburn"}
        paused={ask.asking}
        themePref={look.theme}
      />
      <Rail
        at={sheet ? panel : lesson ? "puzzles" : space}
        visit={visit}
        toggleSheet={(which) => open(panel === which ? null : which)}
        waiting={games.filter(yours).length}
        look={look}
        synced={synced}
        accountNote={accountNote}
        account={() => open("account")}
        full={full}
        fullscreen={fullscreen}
      />
      <main inert={sheet} className={space === "play" ? undefined : "study"}>
        {space === "learn" ? (
          <Learn
            findRank={findRank}
            play={() => visit("play")}
            practice={puzzle}
            finish={look.finish}
          />
        ) : space === "puzzles" ? (
          <Puzzles games={games} finish={look.finish} open={puzzle} />
        ) : g.scoring && !lesson && !review ? (
          <Scoring
            key={g.id + ":" + g.updated}
            game={g}
            commit={commit}
            look={look}
            coordinates={coordinates}
          />
        ) : (
          table
        )}
      </main>
      {panel === "placement" && (
        <RankCheck
          known={knows}
          finish={look.finish}
          stones={look.stones}
          place={sync.place}
          close={() => open(null)}
          play={() => {
            if (solo && !done) visit("play");
            else newGame("solo", size);
          }}
        />
      )}
      {panel && panel !== "placement" && (
        <Drawer
          rail={sheet}
          key={panel}
          title={panelTitle[panel]}
          close={() => open(null)}
          back={back ? () => open(back) : undefined}
        >
          {panel === "habits" && (
            <HabitReview
              key={sync.me?.user?.id}
              sync={sync}
              games={games}
              account={() => open("account")}
              show={(game, index) => {
                switchTo(game);
                setReview({ index, branch: [] });
              }}
            />
          )}
          {panel === "settings" && (
            <>
              <div className="preferences">
                <Materials look={look} />
              </div>
              <Row
                icon={ScanEye}
                label="Your progress"
                sub={rank}
                act={() => open("profile")}
              />
              <Row
                icon={MessageCircle}
                label="Moku’s voice"
                sub={voiceName}
                act={() => open("voice")}
              />
              <Row
                icon={synced ? UserRoundCheck : UserRound}
                label="Account"
                sub={accountNote}
                act={() => open("account")}
              />
              <Row
                icon={BookOpen}
                label="How to play"
                act={() => open("rules")}
              />
              <Row
                icon={full ? Minimize : Maximize}
                label={full ? "Exit fullscreen" : "Fullscreen"}
                act={() => {
                  open(null);
                  void fullscreen();
                }}
              />
              <a className="eval-link" href="/docs/coach-eval-report">
                Go coach evaluation
              </a>
              <LegalLinks />
            </>
          )}
          {panel === "games" && (
            <Games
              games={games}
              selected={g.id}
              choose={switchTo}
              open={open}
            />
          )}
          {panel === "new" && (
            <NewGame
              setup={setup}
              change={setSetup}
              size={size}
              pick={setSize}
              grade={opponent(level.grade)}
              start={(mode) => newGame(mode, size)}
              invite={() => open("invite")}
              join={() => open("join")}
            />
          )}
          {panel === "invite" && (
            <Invite
              setup={setup}
              change={setSetup}
              join={() => open("join")}
              size={size}
              pick={setSize}
              busy={work.busy}
              connect={(mode) => invite(mode, size)}
            />
          )}
          {panel === "join" && (
            <Join
              invited={arrived.join}
              busy={work.busy}
              join={(code) => connect(() => joinGame(code))}
            />
          )}
          {panel === "voice" && (
            <VoiceSheet
              voice={voice}
              coaching={coaching}
              choose={(v) => {
                setVoice((localStorage.playVoice = v));
                track("voice_changed", { voice: v });
              }}
              account={() => open("account")}
            />
          )}
          {panel === "account" && (
            <Account
              sync={sync}
              work={work}
              rank={rank}
              games={games.length}
              justSignedIn={arrived.signIn === "in"}
              findRank={findRank}
              habits={habits}
              openKeys={() => open("keys")}
            />
          )}
          {panel === "keys" && <Keys sync={sync} work={work} />}
          {work.error && <p role="alert">{work.error}</p>}
          {panel === "share" && g.online && (
            <Share code={g.id} yours={g.online.me} />
          )}
          {panel === "profile" && (
            <Profile
              knowRank={knowRank}
              rank={rank}
              level={level}
              placed={!!sync.seed}
              findRank={findRank}
              newGame={() => open("new")}
            />
          )}
          {panel === "resign" && (
            <>
              <p>
                {color(loser)} will lose this game. You can still review it
                afterwards.
              </p>
              <div className="actions">
                <button onClick={() => open(null)}>Cancel</button>
                <button className="primary" onClick={() => void resign()}>
                  Resign
                </button>
              </div>
            </>
          )}
          {panel === "score" && (
            <ScoreSheet
              game={g}
              games={games}
              seed={sync.seed}
              newGame={() => open("new")}
              rematch={rematch}
              review={analyze}
              habits={habits}
            />
          )}
          {panel === "rules" && <Rules puzzles={() => visit("puzzles")} />}
        </Drawer>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

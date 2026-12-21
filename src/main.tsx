import { Scoring } from "./Scoring";
import { LegalLinks } from "./LegalLinks";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowRightLeft,
  BookOpen,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Ellipsis,
  Flag,
  Grid3x3,
  History,
  Fingerprint,
  KeyRound,
  Layers,
  Lightbulb,
  LogOut,
  Maximize,
  SlidersHorizontal,
  LoaderCircle,
  MessageCircle,
  MessageCircleDashed,
  MessageCircleMore,
  MessageCircleOff,
  Minimize,
  Monitor,
  Moon,
  Plus,
  Puzzle,
  ScanEye,
  Sun,
  Trash2,
  Undo2,
  UserRound,
  UserRoundCheck,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import "@misty-step/manaburn/manaburn.css";
import "./style.css";
import "./dialogue.css";
import "./budget.css";
import { CoachingBudget } from "./CoachingBudget";
import { CoordinatesIcon, PassIcon } from "./BoardIcons";
import { PassiveRequest, coachState, playVoice } from "./coachState";
import { isKeyMoment } from "./kata";
import { useDiscussion } from "./dialogue";
import {
  Board,
  StoneSwatch,
  Surface,
  finishes,
  stoneStyles,
  type Finish,
  type StoneStyle,
} from "./Board";
import { RankCheck, rankLabel } from "./RankCheck";
import { HabitReview } from "./HabitReview";
import { Learn } from "./Learn";
import { Insight } from "./Insight";
import { ManaburnRoom } from "./ManaburnRoom";
import { play, replay, score } from "./go";
import { useLibrary } from "./library";
import { createGame, joinGame, sendMove } from "./online";
import { opponent, rankName } from "./rank";
import { track } from "./signals";
import { silence, sound, unlock } from "./sound";
import {
  color,
  counted,
  finished,
  fresh,
  fromGame,
  gameName,
  points,
  progress,
  result,
  starters,
  won,
  type Puzzle as Lesson,
} from "./study";
import { useSync, type ApiKey } from "./sync";
import {
  about,
  ask,
  gloss,
  point,
  reply,
  stepOverlay,
  streamGloss,
  voices,
  wake,
  worthNoting,
  type Voice,
} from "./teacher";
import type { Cell, Game, Position, Read, Size, Verdict } from "./types";
import {
  Drawer,
  Icon,
  Mark,
  Mini,
  Moku,
  RankBadge,
  Row,
  type Mood,
} from "./ui";

type Panel =
  | "placement"
  | "habits"
  | "games"
  | "settings"
  | "new"
  | "invite"
  | "join"
  | "rules"
  | "resign"
  | "score"
  | "profile"
  | "voice"
  | "account"
  | "keys";
type Pop = "look" | "more" | "theme";
const themes = { auto: Monitor, light: Sun, dark: Moon };
const labelTheme = { auto: "System", light: "Light", dark: "Dark" };
const rooms = [
  { id: "paper", name: "Paper" },
  { id: "tatami", name: "Tatami" },
  { id: "clay", name: "Clay wall" },
  { id: "aizome", name: "Indigo cloth" },
  { id: "manaburn", name: "Manaburn" },
  { id: "sumi", name: "Ink wash" },
] as const;
type Room = (typeof rooms)[number]["id"];
const sizeLabel = (n: number) => n + " × " + n;
const stored = <T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
) =>
  allowed.includes(localStorage[key]) ? (localStorage[key] as T) : fallback;

function timeLeft(g: Game) {
  if (!g.online?.deadline) return "";
  const seconds = Math.max(
    0,
    Math.ceil((g.online.deadline - Date.now()) / 1000),
  );
  return seconds >= 86400 && seconds % 86400 === 0
    ? seconds / 86400 + " days left"
    : seconds > 3600
      ? Math.ceil(seconds / 3600) + " hours left"
      : Math.floor(seconds / 60) +
        ":" +
        String(seconds % 60).padStart(2, "0") +
        " left";
}
const yours = (g: Game) =>
  g.online?.joined && g.pos.turn === g.online.me && !finished(g);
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
const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  return s < 45
    ? "just now"
    : s < 3600
      ? Math.round(s / 60) + " min ago"
      : "earlier today";
};

// What a personal API key may read, as the player chooses it.
const keyScopes = [
  { id: "profile", name: "Profile and rank" },
  { id: "games", name: "Game history and moves" },
  { id: "analysis", name: "KataGo analysis of your games" },
];
const dated = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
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
  if (signIn || pro) history.replaceState(null, "", location.pathname);
  return { signIn, pro, sessionId };
})();
type Space = "play" | "learn" | "puzzles";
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
  function visit(next: Space) {
    reset();
    if (here() !== next) location.hash = next;
    setSpace(next);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const back = () => {
      setSpace(here());
      open(null);
    };
    window.addEventListener("hashchange", back);
    return () => window.removeEventListener("hashchange", back);
  }, []);
  const { games, game: g, select, save, merge, warning } = useLibrary();
  const sync = useSync(games, merge);
  const synced = !!sync.me?.user;
  const [panel, setPanel] = useState<Panel | null>(
    arrived.signIn || arrived.pro ? "account" : null,
  );
  const sheet = panel === "games" || panel === "settings";
  const [pop, setPop] = useState<Pop | null>(null);
  const [theme, setTheme] = useState<keyof typeof themes>(
    localStorage.theme || "auto",
  );
  const [finish, setFinish] = useState<Finish>(() =>
    stored("finish", finishes, "Kaya"),
  );
  const [stones, setStones] = useState<StoneStyle>(() =>
    stored(
      "stones",
      stoneStyles.map((s) => s.id),
      "classic",
    ),
  );
  const [room, setRoom] = useState<Room>(() =>
    stored(
      "room",
      rooms.map((r) => r.id),
      "paper",
    ),
  );
  const [preference, setVoice] = useState<Voice>(() =>
    stored(
      "playVoice",
      voices.map((v) => v.id),
      "quiet",
    ),
  );
  const coachingPlan = sync.me?.coaching;
  const voice = playVoice(preference, coachingPlan);
  const passive = useRef(new PassiveRequest());
  const [passiveWaiting, setPassiveWaiting] = useState(false);
  const [check, setCheck] = useState<{
    game: Game;
    verdict: Verdict;
    grade: number;
  } | null>(null);
  const [mute, setMute] = useState(localStorage.muted === "yes");
  const [full, setFull] = useState(false);
  const [size, setSize] = useState<Size>(g.pos.size);
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  // The address a sign-in link was just sent to.
  const [mailed, setMailed] = useState("");
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  // A name is already there, so one press makes a key.
  const [keyName, setKeyName] = useState("My agent");
  const [keyMay, setKeyMay] = useState(keyScopes.map((k) => k.id));
  // A key just made: shown once, here, and never again.
  const [made, setMade] = useState<ApiKey | null>(null);
  const [notice, setNotice] = useState(
    arrived.pro === "canceled"
      ? "Checkout canceled. Your free Go studio is unchanged."
      : arrived.pro === "managed"
        ? "Back from Stripe."
        : "",
  );
  const [err, setErr] = useState(
    arrived.signIn === "failed"
      ? "That sign-in link has expired or was already used. Ask for a new one."
      : "",
  );
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{
    index: number;
    branch: number[];
  } | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [answer, setAnswer] = useState<number | null>(null);
  const [drowsy, setDrowsy] = useState(false);
  const [hint, setHint] = useState<{ move: number; reason: string } | null>(
    null,
  );
  // What Moku last said, the verdict behind it and the position it belongs to.
  const [said, setSaid] = useState<{
    text: string;
    verdict: Verdict;
    game: string;
    at: number;
  } | null>(null);
  const [stall, setStall] = useState<"waking" | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Ask Moku: whether the read is open, what it shows, variation playback, and
  // streaming coach commentary.
  const [asking, setAsking] = useState(false);
  const [pick, setPick] = useState(0);
  const [land, setLand] = useState(false);
  const [varStep, setVarStep] = useState(0);
  const [varPlaying, setVarPlaying] = useState(false);
  const [insightHoverPoint, setInsightHoverPoint] = useState<number | null>(
    null,
  );
  const [boardHoverPoint, setBoardHoverPoint] = useState<number | null>(null);
  const [pinnedPoint, setPinnedPoint] = useState<number | null>(null);
  const [reads, setReads] = useState<Record<string, Read | "failed">>({});
  // What the coach said/is streaming for a position in Ask Moku.
  const [glosses, setGlosses] = useState<
    Record<
      string,
      {
        text: string;
        done: boolean;
        status?: string;
        notice?: { code?: string; text: string };
      } | null
    >
  >({});
  const [, setClock] = useState(0);
  const level = useMemo(() => progress(games, sync.seed), [games, sync.seed]);
  const p = useMemo(() => {
    if (lesson)
      return answer === null ? lesson.start : play(lesson.start, answer)!;
    if (review)
      return replay(g.pos.size, [
        ...g.pos.moves.slice(0, review.index),
        ...review.branch,
      ]);
    return g.pos;
  }, [lesson, answer, review, g.pos]);
  const done = finished(g);
  const end = !lesson && !review && done;
  const pending = g.online && !g.online.joined && !done;
  const solo = g.mode === "solo";
  const engineThinking =
    !review && !lesson && !done && !g.scoring && solo && g.pos.turn === 2;
  const locked = !!(
    busy ||
    p.passes === 2 ||
    (lesson
      ? answer !== null
      : !review && (done || engineThinking || (g.online && !yours(g))))
  );
  const count = games.filter(yours).length;
  const personal = useMemo(
    () =>
      space === "puzzles"
        ? games
            .filter(finished)
            .slice(0, 12)
            .map(fromGame)
            .filter((it): it is Lesson => !!it)
        : [],
    [space, games],
  );
  // The move the game itself continued with, when reviewing the main line.
  const next =
    review && !review.branch.length && review.index < g.pos.moves.length
      ? g.pos.moves[review.index]
      : undefined;
  const key = p.size + ":" + p.moves.join(".") + ":" + (next ?? "");
  const current = asking && !lesson ? reads[key] : undefined;
  let read = current && current !== "failed" ? current : undefined;
  if (read?.game?.final && g.dead && review && !review.branch.length) {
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

  function open(which: Panel | null) {
    setPop(null);
    setPanel(which);
    setErr("");
    setNotice("");
    setMailed("");
    setMade(null);
    if (which === "keys")
      sync.keys().then(setKeys, () => setErr("Couldn’t load your keys."));
  }
  function toggle(which: Pop) {
    setPop(pop === which ? null : which);
  }
  function reset() {
    setLesson(null);
    setAnswer(null);
    setHint(null);
    setReview(null);
    setAsking(false);
    setLand(false);
    open(null);
  }
  function switchTo(game: Game) {
    visit("play");
    select(game.id);
    setSize(game.pos.size);
    setStall(null);
  }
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
  function start(game: Game) {
    save(game);
    switchTo(game);
    track("game_started", { mode: game.mode, size: game.pos.size });
    if (game.mode === "solo") void rouse();
  }
  /** Save a game, noting the moment it finishes. */
  function commit(game: Game) {
    if (
      !g.scoring &&
      game.pos.passes === 2 &&
      (game.mode === "solo" || game.mode === "local")
    )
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
    const keep = asking || withRead;
    visit("play");
    setReview({ index, branch: [] });
    setAsking(keep);
  }
  function puzzle(l: Lesson) {
    visit("play");
    setLesson(l);
  }
  function report(e: unknown) {
    setErr(e instanceof Error ? e.message : "Try again in a moment.");
  }
  async function attemptTo(work: () => Promise<unknown>) {
    setBusy(true);
    setErr("");
    try {
      await work();
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  const connect = (mode: "live" | "correspondence" | "join") =>
    attemptTo(async () => {
      start(await (mode === "join" ? joinGame(code) : createGame(mode, size)));
      setCode("");
    });
  async function move(i: number | "resign") {
    if (busy || (done && !lesson && !review) || (locked && i !== "resign"))
      return;
    setHint(null);
    setNotice("");
    setErr("");
    setPop(null);
    if (i === "resign") open(null);
    const after = i === "resign" ? p : play(p, i);
    if (!after) {
      setNotice("That move would repeat a position or leave no liberties.");
      return;
    }
    if (lesson && i !== "resign") {
      if (lesson.targets.includes(i)) {
        setAnswer(i);
        announce(after);
        track("puzzle_solved", { personal: !starters.includes(lesson) });
      } else setNotice("Not quite. " + lesson.lesson);
    } else if (review && i !== "resign") {
      setReview({ ...review, branch: [...review.branch, i] });
      announce(after);
    } else if (g.online) {
      setBusy(true);
      try {
        commit(await sendMove(g, i));
      } catch (e) {
        setNotice((e as Error).message);
      } finally {
        setBusy(false);
      }
    } else {
      setAsking(false);
      setLand(false);
      commit({
        ...g,
        pos: after,
        resigned: i === "resign" ? p.turn : undefined,
        updated: Date.now(),
      });
    }
  }
  function undo() {
    if (review) {
      setReview({ ...review, branch: review.branch.slice(0, -1) });
    } else {
      const moves = p.moves.slice(0, solo && p.turn === 1 ? -2 : -1);
      save({
        ...g,
        pos: replay(p.size, moves),
        moments: g.moments?.filter((m) => m.ply < moves.length),
        updated: Date.now(),
      });
      setStall(null);
      setAsking(false);
    }
    setHint(null);
    setNotice("");
  }
  function guide() {
    setNotice("");
    setPop(null);
    if (lesson) setHint({ move: lesson.targets[0], reason: lesson.lesson });
    else {
      if (!asking) track("moku_asked", { size: p.size, review: !!review });
      setAsking(!asking);
      setLand(false);
    }
  }
  function look(change: { finish?: Finish; room?: Room; stones?: StoneStyle }) {
    if (change.finish) setFinish((localStorage.finish = change.finish));
    if (change.room)
      setRoom(
        (document.documentElement.dataset.room = localStorage.room =
          change.room),
      );
    if (change.stones)
      setStones(
        (document.documentElement.dataset.stones = localStorage.stones =
          change.stones),
      );
    track("theme_changed", {
      board: change.finish ?? finish,
      room: change.room ?? room,
      stones: change.stones ?? stones,
    });
  }
  useEffect(() => {
    document.documentElement.dataset.stones = stones;
  }, [stones]);
  useEffect(() => {
    track("app_opened", {
      voice,
      board: finish,
      room,
      stones,
      account: synced ? "synced" : "guest",
    });
    if (solo && !done) void rouse();
    const handler = () => setFull(!!document.fullscreenElement);
    const dismiss = (e: PointerEvent) => {
      unlock();
      if (!(e.target as Element).closest(".popup-wrap")) setPop(null);
    };
    const onKey = (e: KeyboardEvent) => {
      unlock();
      if (e.key === "Escape") setPop(null);
    };
    document.addEventListener("fullscreenchange", handler);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("fullscreenchange", handler);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", onKey);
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
      void sync.refreshPlan().catch(report);
      return;
    }
    if (arrived.pro !== "welcome") return;
    if (arrived.sessionId) {
      void sync.confirmCheckout(arrived.sessionId).then(
        (ok) => {
          if (ok) setNotice("Your coaching plan is active.");
        },
        () => {},
      );
    } else {
      void sync.refresh().catch(() => {});
    }
  }, [synced]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4100);
    return () => clearTimeout(timer);
  }, [notice]);
  // Moku's turn: the engine chooses the move and judges the one before it.
  useEffect(() => {
    if (!engineThinking || panel || stall === "failed") return;
    let live = true;
    const began = Date.now();
    const slow = setTimeout(() => live && setStall("waking"), 3500);
    reply(g.pos, level.grade).then(
      async ({ move: i, you }) => {
        // Keep a human beat even when the engine answers at once.
        await new Promise((r) => setTimeout(r, 650 - (Date.now() - began)));
        if (!live) return;
        const pos = play(g.pos, i) ?? play(g.pos, -1)!;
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
        const game = { ...g, pos, moments, updated: Date.now() };
        commit(game);
        if (
          you &&
          pos.passes < 2 &&
          !finished(game) &&
          sync.me?.coach &&
          (voice === "coach" || (voice === "key" && isKeyMoment(you)))
        ) {
          setCheck({ game, verdict: you, grade: level.grade });
        }
      },
      () => live && setStall("failed"),
    );
    return () => {
      live = false;
      clearTimeout(slow);
    };
  }, [
    g,
    engineThinking,
    panel,
    level.grade,
    attempt,
    stall === "failed",
    voice,
    sync.me?.coach,
  ]);
  useEffect(() => {
    if (!check) return;
    if (
      check.game !== g ||
      review ||
      lesson ||
      asking ||
      space !== "play" ||
      (voice !== "key" && voice !== "coach")
    ) {
      setCheck(null);
      return;
    }
    const { verdict, grade } = check;
    const request = passive.current.start();
    const timer = setTimeout(
      () => request.current() && setPassiveWaiting(true),
      250,
    );
    void gloss(
      replay(g.pos.size, g.pos.moves.slice(0, verdict.ply)),
      verdict.played,
      voice,
      g.id,
      grade,
      request.signal,
    )
      .then(({ text, coaching }) => {
        if (!request.current()) return;
        if (coaching) sync.setCoaching(coaching);
        if (text)
          setSaid({ text, verdict, game: g.id, at: g.pos.moves.length });
      })
      .catch(() => {
        /* Keep play available if the coach goes offline. */
      })
      .finally(() => {
        clearTimeout(timer);
        if (request.current()) {
          setPassiveWaiting(false);
          setCheck(null);
        }
      });
    return () => {
      clearTimeout(timer);
      passive.current.cancel();
      setPassiveWaiting(false);
      setCheck(null);
    };
  }, [check, g, voice, review, lesson, asking, space]);
  // Ask Moku follows the position on the board while it is open.
  useEffect(() => {
    setPick(0);
    if (!asking || lesson || p.passes === 2 || reads[key]) return;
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
    (synced ? "account:" : "guest:") +
    g.id +
    ":" +
    key +
    ":" +
    (isReviewGloss ? voice : "hint");
  useEffect(() => {
    const best = read?.lines[0];
    if (!asking || !read || !best || !sync.me?.coach) return;
    if (isReviewGloss) {
      if (voice === "silent" || read.game!.move === best.move) return;
    } else if (read.game?.final || p.passes >= 2) {
      return;
    }
    const existing = glosses[told];
    if (existing !== undefined && (existing === null || existing.done)) return;
    const played = isReviewGloss ? read.game!.move : undefined;
    const ctrl = new AbortController();
    const delay = review ? 220 : 0;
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
            if (meta?.coaching) sync.setCoaching(meta.coaching);
            setGlosses((all) => ({
              ...all,
              [told]: finalText
                ? { text: finalText, done: true }
                : meta?.notice
                  ? {
                      text: "",
                      done: true,
                      notice: { code: meta.code, text: meta.notice },
                    }
                  : null,
            }));
          },
        },
      );
    }, delay);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [asking, read, told, isReviewGloss, sync.me?.coach, voice]);
  // Interactive variation playback: animate move-by-move (1 -> 2 -> 3) when a
  // reading arrives or the player picks another candidate.
  const dialogue = useDiscussion(
    g.id + ":" + key + ":" + asking + ":" + synced,
    p,
    read,
    pick,
    (n) => {
      setPick(n);
      setLand(false);
    },
    sync.setCoaching,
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
    setInsightHoverPoint(null);
    setBoardHoverPoint(null);
    setPinnedPoint(null);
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
    if (reduced) {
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
  const prev = useRef(g);
  useEffect(() => {
    if (
      prev.current.id === g.id &&
      g.pos.moves.length > prev.current.pos.moves.length
    ) {
      if (!review && !lesson) {
        announce(g.pos);
        setHint(null);
      }
    }
    prev.current = g;
  }, [g]);
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setNotice("Fullscreen isn’t available in this browser.");
    }
  }
  const who =
    g.mode === "local"
      ? color(p.turn)
      : g.online
        ? yours(g)
          ? "Your turn"
          : pending
            ? "Waiting"
            : "Their turn"
        : engineThinking
          ? "Moku"
          : "Your turn";
  const finalDead =
    !lesson && p.passes === 2 && (!review || !review.branch.length)
      ? g.dead
      : undefined;
  const tally = score(p, finalDead);
  const turnText = lesson
    ? color(p.turn)
    : review
      ? color(p.turn)
      : end
        ? "Final"
        : who;
  const speaking =
    !asking &&
    (voice === "key" || voice === "coach") &&
    said &&
    said.game === g.id &&
    said.at === g.pos.moves.length
      ? said
      : null;
  const moment = review && g.moments?.find((m) => m.ply === review.index);
  // Moku's own voice. Empty unless there is something to say.
  const speech =
    !solo || lesson || review || end
      ? ""
      : stall === "failed"
        ? "I can’t reach my engine right now."
        : engineThinking
          ? stall === "waking"
            ? "Settling in at the board. One moment."
            : ""
          : speaking
            ? speaking.text
            : voice === "silent"
              ? ""
              : !p.moves.length && !level.games && !sync.seed
                ? "You’re Black. Tap any point to begin."
                : p.passes === 1
                  ? "I pass. Pass too and we’ll count the board."
                  : "";
  // Plain status for everything that isn't Moku talking.
  const status = dialogue.thread.active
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
            ? `${point(next, p.size)} was ${about(moment.loss)} behind · KataGo’s choice: ${point(moment.best, p.size)}`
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
                ? "Send this code to your friend."
                : (p.passes ? "Passed · " : "") +
                  "You’re " +
                  color(g.online.me) +
                  " · " +
                  timeLeft(g)
              : solo
                ? ""
                : p.passes
                  ? color(3 - p.turn) + " passed. Pass again to count."
                  : color(p.turn) + " to play.");
  const line = dialogue.thread.active ? "" : notice || hint?.reason || speech;
  const title = lesson
    ? lesson.name
    : review
      ? "Review"
      : end
        ? result(g).split(" · ")[0]
        : gameName(g);
  const mood: Mood =
    (drowsy && solo && !end) || (stall === "waking" && engineThinking)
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
  const coaching = dialogue.thread.active
    ? !!dialogue.thread.active.text
    : (!!speaking && line === speaking.text) ||
      (asking && !!glosses[told]?.text);
  const coachThinking =
    passiveWaiting ||
    !!dialogue.thread.pending ||
    !!(
      asking &&
      sync.me?.coach &&
      !lesson &&
      p.passes < 2 &&
      current !== "failed" &&
      !(coachingPlan?.plan === "free" && !coachingPlan.freeRemaining) &&
      (!read ||
        (glosses[told] === undefined
          ? read.lines.length &&
            !read.game?.final &&
            (!isReviewGloss ||
              (voice !== "silent" && read.game!.move !== read.lines[0].move))
          : glosses[told] && !glosses[told]?.text && !glosses[told]?.done))
    );
  const voiceState = coachState(
    voice,
    coachThinking,
    coaching || !!dialogue.summary,
  );
  const VoiceIcon =
    voiceState === "Thinking…"
      ? LoaderCircle
      : voiceState === "Coaching"
        ? MessageCircleMore
        : voice === "silent"
          ? MessageCircleOff
          : MessageCircleDashed;
  const findRank = () => open("placement");
  const habits = () => open("habits");
  const habitLink = (
    <Row icon={History} label="Coach me on my habits" act={habits} />
  );
  const rank = level.games || sync.seed ? rankName(level.grade) : "Unranked";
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
  };
  const sizes = (
    <div className="choices" aria-label="Board size">
      {([9, 13, 19] as const).map((n) => (
        <button key={n} aria-pressed={n === size} onClick={() => setSize(n)}>
          {sizeLabel(n)}
        </button>
      ))}
    </div>
  );
  const playing = (x: Game) =>
    x.scoring
      ? "Scoring"
      : x.online
        ? !x.online.joined
          ? "Waiting for a friend"
          : (yours(x) ? "Your turn" : "Their turn") + " · " + timeLeft(x)
        : color(x.pos.turn) + " to play";
  function gameList(list: Game[]) {
    return list.map((x) => (
      <Row
        key={x.id}
        lead={<Mini pos={x.pos} />}
        label={gameName(x) + (x.online ? " · " + x.id : "")}
        selected={g.id === x.id}
        note={yours(x) ? "Your turn" : undefined}
        sub={
          (finished(x) ? result(x) : playing(x)) +
          " · " +
          sizeLabel(x.pos.size) +
          " · Move " +
          x.pos.moves.length
        }
        act={() => switchTo(x)}
      />
    ));
  }
  // What the engine's read draws on the board (stepped interactively).
  // Hovering/tapping inside Insight rings the board intersection; hovering on
  // the board highlights matching coordinates and steps inside Insight.
  const boardFocusPoint = insightHoverPoint ?? pinnedPoint;
  const insightActivePoint =
    boardHoverPoint ?? insightHoverPoint ?? pinnedPoint;
  const boardPos = playback ? playback.boardPos : p;
  const marks = overview && !varStep ? undefined : playback?.marks;
  const varLine = playback?.line;
  const varSteps = playback?.steps ?? [];
  const activeGloss = glosses[told];
  const handleStep = (n: number) => {
    setVarPlaying(false);
    setVarStep(Math.max(0, Math.min(totalSteps, n)));
  };
  const handleTogglePlay = () => {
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
  const handleSelectPoint = (idx: number) => {
    setPinnedPoint((cur) => (cur === idx ? null : idx));
    const found = varSteps.find((s) => s.move === idx);
    if (found) handleStep(found.num);
  };
  const active = games.filter((x) => !finished(x));
  const before = useMemo(
    () =>
      progress(
        games.filter((x) => x.id !== g.id),
        sync.seed,
      ),
    [games, g.id, sync.seed],
  );
  const manage = (plan: "pro" | "master" | "portal") => {
    if (!synced || !coachingPlan) return;
    if (
      plan === "portal" ||
      coachingPlan.portal ||
      coachingPlan.plan !== "free"
    ) {
      void attemptTo(sync.openPortal);
    } else {
      track("pro_upgrade_clicked", { where: "account" });
      void attemptTo(() => sync.startCheckout(plan));
    }
  };
  const accountLine = synced
    ? "Signed in · your games follow you"
    : "Guest · saved in this browser only";
  const voiceSub = voiceName;
  const copy = (text: string, done: string) =>
    navigator.clipboard.writeText(text).then(
      () => setNotice(done),
      () => setErr("Couldn’t copy. Select the text instead."),
    );
  const forAgent = (k: string) =>
    [
      "You can read my Go games, rank and KataGo analysis on Moku. It is read-only.",
      `Documentation: ${location.origin}/agents.md`,
      `Base URL: ${location.origin}/api/v1`,
      `Send this header with every request: Authorization: Bearer ${k}`,
      "Start with GET /api/v1/me, then GET /api/v1/games.",
    ].join("\n");
  const materials = (pop === "look" || panel === "settings") && (
    <>
      <h4>Board</h4>
      <div className="swatches" role="group" aria-label="Board">
        {finishes.map((f) => (
          <button
            key={f}
            aria-label={f === "Manaburn" ? "Manaburn board" : f}
            aria-pressed={finish === f}
            onClick={() => look({ finish: f })}
          >
            <Surface finish={f} />
            <span>{f}</span>
          </button>
        ))}
      </div>
      <h4>Stones</h4>
      <div className="swatches stone-swatches" role="group" aria-label="Stones">
        {stoneStyles.map((s) => (
          <button
            key={s.id}
            title={s.sub}
            aria-label={`${s.name} stones: ${s.sub}`}
            aria-pressed={stones === s.id}
            onClick={() => look({ stones: s.id })}
          >
            <StoneSwatch styleId={s.id} />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      <h4>Room</h4>
      <div className="swatches" role="group" aria-label="Room">
        {rooms.map((r) => (
          <button
            key={r.id}
            aria-label={r.name}
            aria-pressed={room === r.id}
            onClick={() => look({ room: r.id })}
          >
            <span className="room-chip" data-room={r.id} />
            <span>{r.name}</span>
          </button>
        ))}
      </div>
    </>
  );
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
      <button
        className="quiet copy"
        onClick={() =>
          navigator.clipboard
            .writeText(g.id)
            .then(() => setNotice("Code copied."))
            .catch(() => setNotice("Select the code to copy it."))
        }
      >
        {g.id}
        <Copy />
      </button>
    );
  else if (solo && stall === "failed")
    across = (
      <button
        className="quiet"
        onClick={() => {
          setStall(null);
          setAttempt(attempt + 1);
        }}
      >
        Try again
      </button>
    );
  else if (speaking && speaking.verdict.loss > 0 && !engineThinking)
    across = (
      <button
        className="quiet"
        onClick={() => analyze(speaking.verdict.ply, true)}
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
  return (
    <>
      <ManaburnRoom
        active={room === "manaburn"}
        paused={asking}
        themePref={theme}
      />
      <header className="top">
        <button
          className="brand"
          aria-label="Moku home"
          onClick={() => visit("play")}
        >
          <Mark />
          <span>Moku</span>
        </button>
        <nav aria-label="Moku">
          <Icon
            label="Play"
            icon={Grid3x3}
            pressed={!sheet && space === "play" && !lesson}
            act={() => visit("play")}
          >
            Play
          </Icon>
          <Icon
            label="Puzzles"
            icon={Puzzle}
            pressed={
              !sheet && (space === "puzzles" || (space === "play" && !!lesson))
            }
            act={() => visit("puzzles")}
          >
            Puzzles
          </Icon>
          <Icon
            label="Learn"
            icon={BookOpen}
            pressed={!sheet && space === "learn"}
            act={() => visit("learn")}
          >
            Learn
          </Icon>
          <Icon
            label="Games"
            icon={Layers}
            pressed={panel === "games"}
            act={() => open(panel === "games" ? null : "games")}
          >
            Games
            {count > 0 && <b className="badge">{count}</b>}
          </Icon>
          <Icon
            label="Settings"
            icon={SlidersHorizontal}
            pressed={panel === "settings"}
            act={() => open(panel === "settings" ? null : "settings")}
          >
            Settings
          </Icon>
        </nav>
        <div className="tools">
          <Icon
            label={mute ? "Unmute" : "Mute"}
            icon={mute ? VolumeX : Volume2}
            act={() => {
              silence(!mute);
              setMute(!mute);
              if (mute) sound("black");
            }}
          />
          <div className="popup-wrap">
            <Icon
              label={"Theme: " + labelTheme[theme]}
              icon={themes[theme]}
              act={() => toggle("theme")}
            />
            {pop === "theme" && (
              <div className="popup theme">
                {(Object.keys(themes) as (keyof typeof themes)[]).map((k) => {
                  const Glyph = themes[k];
                  return (
                    <button
                      key={k}
                      aria-pressed={theme === k}
                      onClick={() => {
                        setTheme(k);
                        document.documentElement.dataset.theme =
                          localStorage.theme = k;
                        setPop(null);
                      }}
                    >
                      <Glyph />
                      {labelTheme[k]}
                      {theme === k && <Check />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <button
            className={"account" + (synced ? " synced" : "")}
            aria-label={"Account: " + accountLine}
            title={accountLine}
            onClick={() => open("account")}
          >
            {synced ? <UserRoundCheck /> : <UserRound />}
            {!synced && <span>Guest</span>}
          </button>

          <Icon
            className="wide-only"
            label={full ? "Exit fullscreen" : "Fullscreen"}
            icon={full ? Minimize : Maximize}
            act={fullscreen}
          />
        </div>
      </header>
      {space === "learn" ? (
        <main inert={sheet} className="study">
          <Learn
            findRank={findRank}
            play={() => visit("play")}
            practice={puzzle}
            finish={finish}
          />
        </main>
      ) : space === "puzzles" ? (
        <main inert={sheet} className="study">
          <section className="library" data-calm="">
            <h1>Puzzles</h1>
            <h3>Starter puzzles</h3>
            <div className="puzzle-grid">
              {starters.map((l) => (
                <button
                  key={l.name}
                  className="puzzle-card"
                  onClick={() => puzzle(l)}
                >
                  <Mini pos={l.start} finish={finish} large />
                  <span>
                    <strong>{l.name}</strong>
                    <small>{l.task}</small>
                  </span>
                </button>
              ))}
            </div>
            <h3>From your games</h3>
            {personal.length > 0 ? (
              <div className="puzzle-grid">
                {personal.map((l, i) => (
                  <button
                    key={i}
                    className="puzzle-card"
                    onClick={() => puzzle(l)}
                  >
                    <Mini pos={l.start} finish={finish} large />
                    <span>
                      <strong>{l.name}</strong>
                      <small>{l.task}</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p>
                Finish a game with a chance to capture. You’ll find the position
                here to try again.
              </p>
            )}
          </section>
        </main>
      ) : g.scoring && !lesson && !review ? (
        <main inert={sheet}>
          <Scoring
            key={g.id + ":" + g.updated}
            game={g}
            commit={commit}
            finish={finish}
            stones={stones}
            coordinates={coordinates}
          />
        </main>
      ) : (
        <main inert={sheet}>
          <section
            className={
              "table" +
              (lesson ? " puzzle" : "") +
              (asking && !lesson && p.passes < 2 ? " with-insight" : "")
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
                  {!end && !lesson && (asking || (solo && !review)) && (
                    <>
                      {solo && !review && (
                        <RankBadge grade={opponent(level.grade)} />
                      )}
                      <small
                        key={voiceState}
                        className={
                          "voice-state" +
                          (voiceState === "Coaching" ? " active" : "")
                        }
                        title={"Moku’s voice: " + voiceName}
                      >
                        <VoiceIcon /> {voiceState}
                      </small>
                    </>
                  )}
                </div>
                {line ? (
                  <span className="says" key={line}>
                    {line}
                  </span>
                ) : status ? (
                  <span>{status}</span>
                ) : null}
                {solo &&
                  !review &&
                  !lesson &&
                  !asking &&
                  !p.moves.length &&
                  !end && (
                    <button className="study-link" onClick={findRank}>
                      {rankLabel}
                      <ChevronRight />
                    </button>
                  )}
                {(end || (done && review)) && !asking && (
                  <button className="study-link" onClick={habits}>
                    Your habits
                    <ChevronRight />
                  </button>
                )}
              </div>
              {across}
            </div>
            <Board
              p={boardPos}
              move={move}
              finish={finish}
              stones={stones}
              locked={locked || !!dialogue.thread.active}
              coordinates={coordinates}
              dead={finalDead}
              territory={p.passes === 2 ? tally.territory : undefined}
              hint={hint?.move}
              marks={marks}
              line={varLine}
              owner={land ? read?.ownership : undefined}
              focusPoint={asking ? boardFocusPoint : null}
              onHoverPoint={asking ? setBoardHoverPoint : undefined}
            />
            {review && (
              <div className="scrubber">
                <Icon
                  label="Beginning"
                  icon={ChevronsLeft}
                  act={() => analyze(0)}
                />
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
            <div className="dock">
              <div className="state">
                {!end && <span className={"stone c" + p.turn} />}
                <div>
                  <strong>
                    {lesson && answer !== null ? "Solved" : turnText}
                  </strong>
                  {!lesson && (
                    <span className="move">
                      {solo &&
                      !review &&
                      !end &&
                      p.passes === 1 &&
                      !engineThinking
                        ? "Moku passed"
                        : "Move " + p.moves.length}
                    </span>
                  )}
                </div>
                {!lesson && !review && (
                  <div
                    role="group"
                    className="captures"
                    aria-label="Captures"
                    title="Captures by Black and White"
                  >
                    <small>Captures</small>
                    <span
                      aria-label={"Black captured " + p.captures[0]}
                      role="img"
                    >
                      <i className="stone c1" />
                      {p.captures[0]}
                    </span>
                    <span
                      aria-label={"White captured " + p.captures[1]}
                      role="img"
                    >
                      <i className="stone c2" />
                      {p.captures[1]}
                    </span>
                  </div>
                )}
              </div>
              <button
                className="coordinate-toggle"
                aria-pressed={coordinates}
                title="Board coordinates"
                aria-label="Board coordinates"
                onClick={() => {
                  localStorage.coords = coordinates ? "off" : "on";
                  showCoordinates(!coordinates);
                }}
              >
                <CoordinatesIcon />
              </button>
              {lesson ? (
                <>
                  {answer === null ? (
                    <Icon icon={Lightbulb} act={guide} label="Hint" />
                  ) : (
                    <button
                      className="primary"
                      onClick={() =>
                        puzzle(
                          starters[
                            (starters.indexOf(lesson) + 1) % starters.length
                          ],
                        )
                      }
                    >
                      Next
                    </button>
                  )}
                </>
              ) : review ? (
                <>
                  {review.branch.length > 0 && (
                    <button
                      className="plain"
                      onClick={() => analyze(review.index)}
                    >
                      Reset
                    </button>
                  )}
                  <button
                    className="plain tinted"
                    aria-pressed={asking}
                    onClick={guide}
                    disabled={p.passes === 2}
                  >
                    <Lightbulb />
                    Ask Moku
                  </button>
                  <button className="plain" onClick={reset}>
                    Done
                  </button>
                </>
              ) : (
                <>
                  <div className="popup-wrap anchor-dock">
                    <button
                      className="material"
                      title={"Board and room: " + finish}
                      aria-label={"Board and room: " + finish}
                      onClick={() => toggle("look")}
                    >
                      <Surface finish={finish} />
                      <ChevronDown />
                    </button>
                    {pop === "look" && (
                      <div className="popup look">{materials}</div>
                    )}
                  </div>
                  <i />
                  {end ? (
                    <>
                      {!g.resigned && !g.online?.timeout && (
                        <button className="plain" onClick={() => open("score")}>
                          Score
                        </button>
                      )}
                      <button
                        className="plain tinted"
                        onClick={() => analyze()}
                      >
                        Review
                      </button>
                    </>
                  ) : (
                    <>
                      {!g.online && (
                        <button
                          className="plain undo"
                          aria-label="Undo"
                          title="Undo"
                          onClick={undo}
                          disabled={!p.moves.length}
                        >
                          <Undo2 />
                          <span>Undo</span>
                        </button>
                      )}
                      <button
                        className="plain pass"
                        title="Pass turn"
                        disabled={locked}
                        onClick={() => move(-1)}
                      >
                        <PassIcon />
                        Pass
                      </button>
                      <div className="popup-wrap">
                        <Icon
                          label="More"
                          icon={Ellipsis}
                          act={() => toggle("more")}
                        />
                        {pop === "more" && (
                          <div className="popup more">
                            <small>
                              Captures · Black {p.captures[0]} · White{" "}
                              {p.captures[1]}
                            </small>
                            {solo && (
                              <button disabled={locked} onClick={guide}>
                                <Lightbulb />
                                Ask Moku for a hint
                              </button>
                            )}
                            <button onClick={() => analyze()}>
                              <History />
                              Review game
                            </button>
                            <button onClick={findRank}>
                              <ScanEye />
                              {rankLabel}
                            </button>
                            <button onClick={habits}>
                              <BookOpen />
                              Your habits
                            </button>
                            <button onClick={() => open("new")}>
                              <Plus />
                              New game
                            </button>
                            <button
                              disabled={engineThinking || busy}
                              onClick={() => open("resign")}
                            >
                              <Flag />
                              Resign
                            </button>
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
            {asking && !lesson && p.passes < 2 && (
              <Insight
                key={key}
                dialogue={dialogue}
                read={variation}
                failed={current === "failed"}
                size={p.size}
                mover={p.turn}
                pick={pick}
                choose={setPick}
                land={land}
                setLand={setLand}
                gloss={activeGloss?.text || null}
                glossNotice={activeGloss?.notice ?? null}
                coaching={coachingPlan}
                onOpenAccount={() => open("account")}
                streaming={
                  !!(activeGloss && !activeGloss.done && activeGloss.text)
                }
                statusLabel={activeGloss?.status}
                considering={
                  !!(activeGloss && !activeGloss.done && !activeGloss.text)
                }
                steps={varSteps}
                step={varStep}
                playing={varPlaying}
                onStep={handleStep}
                onTogglePlay={handleTogglePlay}
                activePoint={insightActivePoint}
                onHoverPoint={setInsightHoverPoint}
                onSelectPoint={handleSelectPoint}
                retry={() => setReads(({ [key]: _, ...rest }) => rest)}
                close={() => {
                  setAsking(false);
                  setLand(false);
                  setVarPlaying(false);
                  setInsightHoverPoint(null);
                  setBoardHoverPoint(null);
                  setPinnedPoint(null);
                }}
              />
            )}
          </section>
        </main>
      )}
      {panel === "placement" && (
        <RankCheck
          finish={finish}
          stones={stones}
          place={sync.place}
          close={() => open(null)}
          play={() => {
            if (solo && !done) visit("play");
            else start(fresh("solo", size));
          }}
        />
      )}
      {panel && panel !== "placement" && (
        <Drawer
          rail={sheet}
          key={panel}
          title={panelTitle[panel]}
          close={() => open(null)}
          back={
            panel === "invite" || panel === "join"
              ? () => open("new")
              : panel === "keys"
                ? () => open("account")
                : ["rules", "profile", "voice", "account"].includes(panel)
                  ? () => open("settings")
                  : undefined
          }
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
              <div className="preferences">{materials}</div>
              <Row
                icon={ScanEye}
                label="Your progress"
                sub={rank}
                act={() => open("profile")}
              />
              <Row
                icon={MessageCircle}
                label="Moku’s voice"
                sub={voiceSub}
                act={() => open("voice")}
              />
              <Row
                icon={synced ? UserRoundCheck : UserRound}
                label="Account"
                sub={accountLine}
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
          {panel === "new" && (
            <>
              {sizes}
              <Row
                lead={<Moku />}
                label={
                  <>
                    Play with Moku <RankBadge grade={opponent(level.grade)} />
                  </>
                }
                sub="A teaching game. You play Black."
                act={() => start(fresh("solo", size))}
              />
              <Row
                icon={ArrowRightLeft}
                label="Pass & Play"
                sub="Share this board with a friend."
                act={() => start(fresh("local", size))}
              />
              <Row
                icon={Users}
                label="Invite a friend"
                sub="Live or correspondence."
                act={() => open("invite")}
              />
              <Row
                icon={Grid3x3}
                label="Join a game"
                act={() => open("join")}
              />
              <p>Your current game stays in Games.</p>
            </>
          )}
          {panel === "games" && (
            <>
              <button className="primary" onClick={() => open("new")}>
                <Plus />
                New game
              </button>
              {active.some(yours) && (
                <>
                  <h3>Your turn</h3>
                  {gameList(active.filter(yours))}
                </>
              )}
              <h3>In progress</h3>
              {gameList(active.filter((x) => !yours(x)))}
              {!active.some((x) => x.online) && (
                <p>
                  No games with friends yet. Invite one, or join with their
                  code.
                </p>
              )}
              <div className="actions">
                <button onClick={() => open("invite")}>Invite a friend</button>
                <button onClick={() => open("join")}>Join by code</button>
              </div>
              {games.some(finished) && (
                <>
                  <h3>Finished</h3>
                  {gameList(games.filter(finished))}
                </>
              )}
            </>
          )}
          {panel === "invite" && (
            <>
              {sizes}
              <p>
                Choose how long each turn lasts. Share your code with a friend
                on another device or browser. You’ll play Black.
              </p>
              <fieldset disabled={busy}>
                <Row
                  label="Live"
                  sub="2 minutes per move"
                  act={() => connect("live")}
                />
                <Row
                  label="Correspondence"
                  sub="3 days per move"
                  act={() => connect("correspondence")}
                />
              </fieldset>
              <p>
                The clock starts when your friend joins. If time runs out, that
                player loses. Return in this browser, or sign in on another
                device, to keep your seat.
              </p>
            </>
          )}
          {panel === "join" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void connect("join");
              }}
            >
              <label>
                Invite code
                <input
                  value={code}
                  required
                  autoComplete="off"
                  maxLength={14}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="8 characters"
                />
              </label>
              <p>You’ll play White. Joining starts the clock for Black.</p>
              <button type="submit" className="primary" disabled={busy}>
                Join game
              </button>
            </form>
          )}
          {panel === "voice" && (
            <>
              <div className="portrait">
                <Moku mood={voice === "silent" ? "asleep" : "pleased"} />
                <p>
                  Choose when Moku speaks during play. You can still ask at any
                  time.
                </p>
              </div>
              <div role="radiogroup" aria-label="Moku’s voice">
                {voices.map((v) => (
                  <button
                    key={v.id}
                    role="radio"
                    aria-checked={voice === v.id}
                    disabled={
                      (v.id === "coach" || v.id === "key") &&
                      v.id !== playVoice(v.id, coachingPlan)
                    }
                    className="option"
                    onClick={() => {
                      setVoice((localStorage.playVoice = v.id));
                      track("voice_changed", { voice: v.id });
                    }}
                  >
                    <span>
                      {v.name}
                      <small>
                        {v.about}
                        {v.id === "coach"
                          ? " · Master"
                          : v.id === "key"
                            ? " · Pro & Master"
                            : ""}
                      </small>
                    </span>
                    {voice === v.id && <Check />}
                  </button>
                ))}
              </div>
              <CoachingBudget
                surface="voice"
                coaching={coachingPlan}
                onAccount={() => open("account")}
              />
              <a className="eval-link" href="/docs/coach-eval-report">
                How Moku’s coach is tested
              </a>
            </>
          )}
          {panel === "account" && (
            <>
              <div className="portrait">
                {synced ? <UserRoundCheck /> : <UserRound />}
                <div>
                  <h3>{synced ? "Signed in" : "You’re playing as a guest"}</h3>
                  <p>
                    {synced
                      ? `${sync.me!.user!.email ?? "With a passkey"}. Games and rank sync across devices. Last synced ${ago(sync.syncedAt)}.`
                      : "Games and rank stay in this browser. Sign in to sync them across devices."}
                  </p>
                </div>
              </div>
              <dl className="facts">
                <div>
                  <dt>Rank</dt>
                  <dd>{rank}</dd>
                </div>
                <div>
                  <dt>Games</dt>
                  <dd>{games.length}</dd>
                </div>
              </dl>
              <Row icon={ScanEye} label={rankLabel} act={findRank} />
              {habitLink}
              {arrived.signIn === "in" && synced && !err && (
                <p role="status">
                  You’re signed in. Your games sync with this account.
                </p>
              )}
              <CoachingBudget
                surface="account"
                signedIn={synced}
                coaching={coachingPlan}
                busy={busy}
                onBilling={manage}
              />
              {synced ? (
                <fieldset disabled={busy}>
                  <Row
                    icon={KeyRound}
                    label={
                      sync.me!.user!.passkeys
                        ? "Add another passkey"
                        : "Add a passkey"
                    }
                    sub={
                      sync.me!.user!.passkeys
                        ? "This account can already sign in with your fingerprint, face or device PIN."
                        : "Next time, sign in with your fingerprint, face or device PIN."
                    }
                    act={() =>
                      attemptTo(async () => {
                        await sync.addPasskey();
                        setNotice("Passkey added.");
                      })
                    }
                  />
                  <Row
                    icon={ScanEye}
                    label="Personal API keys"
                    sub="Let your own agent read your games and analysis."
                    act={() => open("keys")}
                  />
                  <Row
                    icon={LogOut}
                    label="Sign out"
                    sub="Games already here stay in this browser."
                    act={() => attemptTo(sync.leave)}
                  />
                  {notice && <p role="status">{notice}</p>}
                </fieldset>
              ) : !sync.me?.signIn.on ? (
                <p>Sign-in isn’t set up on this copy of Moku.</p>
              ) : mailed ? (
                <div className="code" role="status">
                  <strong>Check your email</strong>
                  <p>
                    A sign-in link is on its way to {mailed}. It works once, for
                    ten minutes. Open it on this device to bring these games
                    with you.
                  </p>
                  <button
                    className="plain tinted"
                    onClick={() => setMailed("")}
                  >
                    Use a different address
                  </button>
                </div>
              ) : (
                <>
                  {sync.me.signIn.email && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void attemptTo(async () => {
                          await sync.sendLink(email.trim());
                          setMailed(email.trim());
                        });
                      }}
                    >
                      <label>
                        Email
                        <input
                          type="email"
                          value={email}
                          required
                          autoComplete="email"
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="you@example.com"
                        />
                      </label>
                      <button type="submit" className="primary" disabled={busy}>
                        Email me a sign-in link
                      </button>
                      <p>New here? The link creates your account.</p>
                    </form>
                  )}
                  <fieldset disabled={busy}>
                    <Row
                      icon={Fingerprint}
                      label="Create an account with a passkey"
                      sub="No email. Keep access to your device or passkey."
                      act={() =>
                        attemptTo(async () => {
                          await sync.passkeyStart();
                          setNotice(
                            "Account created. The games in this browser are now in it.",
                          );
                        })
                      }
                    />
                    <Row
                      icon={KeyRound}
                      label="Sign in with a passkey"

                      act={() => attemptTo(sync.passkeySignIn)}
                    />
                  </fieldset>
                </>
              )}
            </>
          )}
          {panel === "keys" && (
            <>
              <p>
                A key lets an agent you trust read your rank, your games and
                KataGo’s analysis of them. It can’t play, change or delete
                anything.{" "}
                <a href="/agents.md" target="_blank" rel="noreferrer">
                  How the API works
                </a>
              </p>
              {made?.key && (
                <div className="code key">
                  <strong>Copy this key now</strong>
                  <code>{made.key}</code>
                  <p>
                    This is the only time it’s shown. Moku keeps a fingerprint
                    of it, not the key.
                  </p>
                  <div className="actions stacked">
                    <button onClick={() => copy(made.key!, "Key copied.")}>
                      <Copy />
                      Copy key
                    </button>
                    <button
                      onClick={() =>
                        copy(
                          forAgent(made.key!),
                          "Instructions copied. Paste them to your agent.",
                        )
                      }
                    >
                      <Copy />
                      Copy for my agent
                    </button>
                  </div>
                  {notice && <p role="status">{notice}</p>}
                </div>
              )}
              <h3>Your keys</h3>
              {keys === null ? (
                <p>Loading…</p>
              ) : keys.length ? (
                <ul className="keys">
                  {keys.map((k) => (
                    <li key={k.id}>
                      <span>
                        {k.name}
                        <small>
                          {k.start}… · made {dated(k.created)} ·{" "}
                          {k.used ? "last used " + dated(k.used) : "never used"}
                        </small>
                        <small>
                          Reads:{" "}
                          {keyScopes
                            .filter((x) => k.scopes.includes(x.id))
                            .map((x) => x.name)
                            .join(" · ")}
                        </small>
                      </span>
                      <button
                        className="plain tinted"
                        aria-label={"Revoke " + k.name}
                        disabled={busy}
                        onClick={() =>
                          attemptTo(async () => {
                            await sync.revokeKey(k.id);
                            if (made?.id === k.id) setMade(null);
                            setKeys(await sync.keys());
                          })
                        }
                      >
                        <Trash2 />
                        Revoke
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No keys yet.</p>
              )}
              <h3>New key</h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void attemptTo(async () => {
                    setNotice("");
                    setMade(await sync.createKey(keyName.trim(), keyMay));
                    setKeyName("My agent");
                    setKeys(await sync.keys());
                  });
                }}
              >
                <label>
                  Name
                  <input
                    value={keyName}
                    required
                    maxLength={32}
                    autoComplete="off"
                    onChange={(e) => setKeyName(e.target.value)}
                    placeholder="My agent"
                  />
                </label>
                <fieldset className="checks">
                  <legend>It may read</legend>
                  {keyScopes.map((k) => (
                    <label key={k.id}>
                      <input
                        type="checkbox"
                        checked={keyMay.includes(k.id)}
                        onChange={(e) =>
                          setKeyMay(
                            e.target.checked
                              ? [...keyMay, k.id]
                              : keyMay.filter((x) => x !== k.id),
                          )
                        }
                      />
                      {k.name}
                    </label>
                  ))}
                </fieldset>
                <button
                  type="submit"
                  className="primary"
                  disabled={busy || !keyMay.length}
                >
                  Create key
                </button>
              </form>
            </>
          )}
          {err && <p role="alert">{err}</p>}
          {panel === "profile" && (
            <>
              <div className="portrait">
                <Moku />
                <div>
                  <h3>{rank}</h3>
                  <p>
                    {sync.seed && !level.games
                      ? "From your five-position rank check."
                      : level.games
                        ? `From ${level.games} finished ${level.games === 1 ? "game" : "games"} with Moku.`
                        : "Finish a game with Moku to earn a rank."}
                  </p>
                </div>
              </div>
              <Row icon={ScanEye} label={rankLabel} act={findRank} />
              {level.games > 0 && (
                <dl className="facts">
                  <div>
                    <dt>Games</dt>
                    <dd>{level.games}</dd>
                  </div>
                  <div>
                    <dt>You won</dt>
                    <dd>{level.wins}</dd>
                  </div>
                  <div>
                    <dt>Moku won</dt>
                    <dd>{level.games - level.wins}</dd>
                  </div>
                </dl>
              )}
              <p>
                Moku’s moves come from KataGo, a neural-network Go engine. It
                plays the way people of a chosen rank play, from 30 kyu to 9
                dan, and sits one stone above you. At every rank the aim is the
                same: Moku wins about six games in ten, and you win about four.
              </p>
              <p>
                Win and Moku steps up. Lose and it eases off, so the record
                above settles near that balance. Early games move your rank in
                large steps, later ones in small ones. A game counts once it
                runs twice as many moves as the board is wide.
              </p>
              <Row label="Play with Moku" act={() => open("new")} />
            </>
          )}
          {panel === "resign" && (
            <>
              <p>
                {color(g.online?.me ?? p.turn)} will lose this game. You can
                still review it afterwards.
              </p>
              <div className="actions">
                <button onClick={() => open(null)}>Cancel</button>
                <button className="primary" onClick={() => move("resign")}>
                  Resign
                </button>
              </div>
            </>
          )}
          {panel === "score" && (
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
                    width:
                      (tally.black / (tally.black + tally.white)) * 100 + "%",
                  }}
                />
              </div>
              <div className="actions">
                <button className="primary" onClick={() => open("new")}>
                  New game
                </button>
                <button onClick={() => analyze()}>Review game</button>
              </div>
              {habitLink}
              <table className="tally">
                <thead>
                  <tr>
                    <td />
                    <th scope="col">
                      <span className="stone c1" />
                      {solo ? "You" : "Black"}
                    </th>
                    <th scope="col">
                      <span className="stone c2" />
                      {solo ? "Moku" : "White"}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">Stones</th>
                    <td>
                      {
                        p.board.filter(
                          (k, i) => k === 1 && !finalDead?.includes(i),
                        ).length
                      }
                    </td>
                    <td>
                      {
                        p.board.filter(
                          (k, i) => k === 2 && !finalDead?.includes(i),
                        ).length
                      }
                    </td>
                  </tr>
                  <tr>
                    <th scope="row">Territory</th>
                    <td>{tally.territory.filter((k) => k === 1).length}</td>
                    <td>{tally.territory.filter((k) => k === 2).length}</td>
                  </tr>
                  <tr>
                    <th scope="row">For playing second</th>
                    <td>–</td>
                    <td>6½</td>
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
                Each stone and each point of surrounded territory counts one
                point. Shared space counts for no one.
              </p>
              {solo && (
                <p className="rank-line">
                  {counted(g) ? (
                    <>
                      Your rank:{" "}
                      <b>
                        {before.games || sync.seed
                          ? rankName(before.grade)
                          : "Unranked"}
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
                        sub={`Lost ${about(m.loss)} · KataGo’s choice: ${point(m.best, p.size)}`}
                        act={() => analyze(m.ply, true)}
                      />
                    ))}
                </>
              )}
            </>
          )}
          {panel === "rules" && (
            <>
              <h3>Surround more of the board</h3>
              <p>
                Black plays first. Take turns placing one stone on an empty
                intersection. Try a corner to start.
              </p>
              <h3>Keep a way out</h3>
              <p>
                Adjacent empty points are liberties. Stones connected along the
                lines share them. Take the last liberty and you capture the
                whole group.
              </p>
              <p>
                You can’t leave your stones without liberties or recreate a
                previous board. A group with two separate enclosed spaces,
                called eyes, can’t be captured.
              </p>
              <h3>Count the board</h3>
              <p>
                After two passes, tap groups to mark them dead or resume play.
                In online friend games, capture dead stones before passing. Your
                stones and the empty points you surround count toward your area.
                White gets 6½ extra points for going second.
              </p>
              <Row label="Try a puzzle" act={() => visit("puzzles")} />
            </>
          )}
        </Drawer>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

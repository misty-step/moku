import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowLeft,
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
  Layers,
  Lightbulb,
  Maximize,
  Menu,
  Minimize,
  Monitor,
  Moon,
  Plus,
  Puzzle,
  Sun,
  Undo2,
  Users,
  Volume2,
  VolumeX,
  X,
  BookOpen,
  ArrowRightLeft,
  ScanEye,
  type LucideIcon,
} from "lucide-react";
import "@misty-step/manaburn/manaburn.css";
import "./style.css";
import { Board, Surface, finishes, type Finish } from "./Board";
import { play, replay, score } from "./go";
import { advise } from "./teacher";
import type { Game, Size, Position } from "./types";
import {
  finished,
  fresh,
  color,
  teaching,
  strength,
  result,
  starters,
  fromGame,
  gameName,
  type Puzzle as Lesson,
} from "./study";
import { createGame, joinGame, sendMove } from "./online";
import { useLibrary } from "./library";
import { unlock, sound, silence } from "./sound";

type Panel =
  | "games"
  | "menu"
  | "new"
  | "invite"
  | "join"
  | "puzzles"
  | "rules"
  | "resign"
  | "score"
  | "profile";
type Pop = "material" | "more" | "theme";
const themes = { auto: Monitor, light: Sun, dark: Moon };
const labelTheme = { auto: "System", light: "Light", dark: "Dark" };
const sizeLabel = (n: number) => n + " × " + n;
function Face({ thinking = false }) {
  return (
    <svg
      className={"face" + (thinking ? " thinking" : "")}
      viewBox="0 0 56 50"
      aria-hidden
    >
      <path
        d="M4 35C.5 26 7 11 19 7c5-2 8-2 12-5l-1 4c4 0 6-1 9-2l-2 4c10 3 17 14 15 26-1 10-13 13-25 13S7 44 4 35"
        fill="#23231f"
      />
      <path
        d="M10 22q3-8 12-11"
        stroke="#52524a"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
      />
      <g fill="#fffdf3">
        <ellipse cx="22" cy="27" rx="2.1" ry="3.3" />
        <ellipse cx="36" cy="27" rx="2.1" ry="3.3" />
      </g>
    </svg>
  );
}
function Icon({
  label,
  icon: Glyph,
  act,
  children,
  disabled = false,
  pressed,
}: {
  label: string;
  icon: LucideIcon;
  act: () => void;
  children?: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      className="icon"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      onClick={act}
      disabled={disabled}
    >
      <Glyph />
      {children}
    </button>
  );
}
function Row({
  icon: Glyph,
  label,
  sub,
  act,
  selected = false,
}: {
  icon?: LucideIcon;
  label: string;
  sub?: string;
  act: () => void;
  selected?: boolean;
}) {
  return (
    <button className="row" onClick={act}>
      {Glyph && <Glyph />}
      <span>
        {label}
        {sub && <small>{sub}</small>}
      </span>
      {selected ? <Check /> : <ChevronRight />}
    </button>
  );
}
function Drawer({
  title,
  back,
  close,
  children,
}: {
  title: string;
  back?: () => void;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <article>
        <header>
          {back && <Icon label="Back" icon={ArrowLeft} act={back} />}
          <h2>{title}</h2>
          <Icon label="Close" icon={X} act={close} />
        </header>
        {children}
      </article>
    </dialog>
  );
}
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
function App() {
  const { games, game: g, select, save, warning } = useLibrary();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [theme, setTheme] = useState<keyof typeof themes>(
    localStorage.theme || "auto",
  );
  const [finish, setFinish] = useState<Finish>(localStorage.finish || "Kaya");
  const [mute, setMute] = useState(localStorage.muted === "yes");
  const [full, setFull] = useState(false);
  const [size, setSize] = useState<Size>(g.pos.size);
  const [code, setCode] = useState("");
  const [notice, setNotice] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [review, setReview] = useState<{
    index: number;
    branch: number[];
  } | null>(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [answer, setAnswer] = useState<number | null>(null);
  const [hint, setHint] = useState<{ move: number; reason: string } | null>(
    null,
  );
  const [, setClock] = useState(0);
  const level = useMemo(() => strength(games), [games]);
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
  const thinking = !review && !lesson && !done && solo && g.pos.turn === 2;
  const locked = !!(
    busy ||
    p.passes === 2 ||
    (lesson
      ? answer !== null
      : !review && (done || thinking || (g.online && !yours(g))))
  );
  const count = games.filter(yours).length;
  const personal = useMemo(
    () =>
      panel === "puzzles"
        ? games
            .filter(finished)
            .slice(0, 12)
            .map(fromGame)
            .filter((it): it is Lesson => !!it)
        : [],
    [panel, games],
  );
  function open(which: Panel | null) {
    setPop(null);
    setPanel(which);
    setErr("");
    setNotice("");
  }
  function toggle(which: Pop) {
    setPop(pop === which ? null : which);
  }
  function reset() {
    setLesson(null);
    setAnswer(null);
    setHint(null);
    setReview(null);
    open(null);
  }
  function switchTo(game: Game) {
    reset();
    select(game.id);
    setSize(game.pos.size);
  }
  function start(game: Game) {
    save(game);
    switchTo(game);
  }
  function analyze(index = g.pos.moves.length) {
    reset();
    setReview({ index, branch: [] });
  }
  function puzzle(l: Lesson) {
    reset();
    setLesson(l);
  }
  function report(e: unknown) {
    setErr(e instanceof Error ? e.message : "Try again in a moment.");
  }
  async function connect(mode: "live" | "correspondence" | "join") {
    setBusy(true);
    setErr("");
    try {
      start(await (mode === "join" ? joinGame(code) : createGame(mode, size)));
      setCode("");
    } catch (e) {
      report(e);
    } finally {
      setBusy(false);
    }
  }
  async function move(i: number | "resign") {
    if (busy || (done && !lesson && !review) || (locked && i !== "resign"))
      return;
    setHint(null);
    setNotice("");
    setErr("");
    setPop(null);
    if (i === "resign") open(null);
    const next = i === "resign" ? p : play(p, i);
    if (!next) {
      setNotice("That move would repeat a position or leave no liberties.");
      return;
    }
    if (lesson && i !== "resign") {
      if (lesson.targets.includes(i)) {
        setAnswer(i);
        announce(next);
      } else setNotice("Not quite. " + lesson.lesson);
    } else if (review && i !== "resign") {
      setReview({ ...review, branch: [...review.branch, i] });
      announce(next);
    } else if (g.online) {
      setBusy(true);
      try {
        save(await sendMove(g, i));
      } catch (e) {
        setNotice((e as Error).message);
      } finally {
        setBusy(false);
      }
    } else
      save({
        ...g,
        pos: next,
        resigned: i === "resign" ? p.turn : undefined,
        updated: Date.now(),
      });
  }
  function undo() {
    if (review) {
      setReview({ ...review, branch: review.branch.slice(0, -1) });
    } else {
      const moves = p.moves.slice(0, solo && p.turn === 1 ? -2 : -1);
      save({ ...g, pos: replay(p.size, moves), updated: Date.now() });
    }
    setHint(null);
    setNotice("");
  }
  function guide() {
    setNotice("");
    setPop(null);
    setHint(
      lesson
        ? { move: lesson.targets[0], reason: lesson.lesson }
        : advise(p, 1),
    );
  }
  useEffect(() => {
    const handler = () => setFull(!!document.fullscreenElement);
    const dismiss = (e: PointerEvent) => {
      unlock();
      if (!(e.target as Element).closest(".popup-wrap")) setPop(null);
    };
    const key = (e: KeyboardEvent) => {
      unlock();
      if (e.key === "Escape") setPop(null);
    };
    document.addEventListener("fullscreenchange", handler);
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("fullscreenchange", handler);
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    if (!games.some((x) => x.online && !finished(x))) return;
    const id = setInterval(() => setClock((c) => c + 1), 1000);
    return () => clearInterval(id);
  }, [games]);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4100);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (!thinking || panel) return;
    const timer = setTimeout(() => {
      const i = advise(g.pos, level.level).move;
      save({ ...g, pos: play(g.pos, i)!, updated: Date.now() });
    }, 950);
    return () => clearTimeout(timer);
  }, [g, thinking, panel, level.level]);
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
        : thinking
          ? "Moku"
          : "Your turn";
  const tally = score(p);
  const turnText = lesson
    ? color(p.turn)
    : review
      ? color(p.turn)
      : end
        ? "Final"
        : who;
  const msg =
    notice ||
    hint?.reason ||
    (lesson
      ? answer === null
        ? lesson.task
        : "Solved. " + lesson.lesson
      : review
        ? review.branch.length
          ? "Variation · " +
            review.branch.length +
            (review.branch.length === 1 ? " move" : " moves")
          : p.passes === 2
            ? "Step back to explore another move."
            : "Place a stone to try a variation."
        : warning ||
          (end
            ? g.resigned
              ? "Resignation"
              : g.online?.timeout
                ? "Time expired"
                : "Black " + tally.black + " · White " + tally.white
            : g.online
              ? pending
                ? "Send this code to your friend."
                : (p.passes ? "Passed · " : "") +
                  "You’re " +
                  color(g.online.me) +
                  " · " +
                  timeLeft(g)
              : solo
                ? thinking
                  ? "Thinking…"
                  : teaching(p)
                : p.passes
                  ? color(3 - p.turn) + " passed. Pass again to count."
                  : color(p.turn) + " to play."));
  const title = lesson
    ? lesson.name
    : review
      ? "Review"
      : end
        ? result(g).split(" · ")[0]
        : gameName(g);
  const panelTitle = {
    menu: "Menu",
    games: "Games",
    new: "New game",
    invite: "Invite a friend",
    join: "Join a game",
    puzzles: "Puzzles",
    rules: "How to play",
    resign: "Resign game?",
    score: "Area score",
    profile: "Your progress",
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
  function gameList(list: Game[]) {
    return list.map((x) => (
      <Row
        key={x.id}
        label={gameName(x) + (x.online ? " · Code " + x.id : "")}
        selected={g.id === x.id}
        sub={
          (finished(x)
            ? result(x)
            : x.online
              ? !x.online.joined
                ? "Waiting for a friend"
                : (yours(x) ? "Your turn" : "Their turn") + " · " + timeLeft(x)
              : sizeLabel(x.pos.size) +
                " · " +
                color(x.pos.turn) +
                " to play") +
          " · Move " +
          x.pos.moves.length
        }
        act={() => switchTo(x)}
      />
    ));
  }
  return (
    <>
      <header className="top">
        <div className="brand">
          <svg viewBox="0 0 48 24" aria-hidden>
            <circle cx="11" cy="12" r="10.6" fill="currentColor" />
            <circle
              cx="37"
              cy="12"
              r="9"
              stroke="currentColor"
              strokeWidth="3.2"
              fill="none"
            />
          </svg>
          Moku
        </div>
        <nav>
          <Icon label="Games" icon={Layers} act={() => open("games")}>
            {count > 0 && <b className="badge">{count}</b>}
          </Icon>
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
          <Icon label="Menu" icon={Menu} act={() => open("menu")} />
          <Icon
            label={full ? "Exit fullscreen" : "Fullscreen"}
            icon={full ? Minimize : Maximize}
            act={fullscreen}
          />
        </nav>
      </header>
      <main>
        <section className="table">
          <div className="across">
            {solo || lesson || review ? (
              <Face thinking={thinking} />
            ) : (
              <Users />
            )}
            <div className="speech" aria-live="polite">
              <strong>{title}</strong>
              <span>{msg}</span>
            </div>
            {lesson || review ? (
              <Icon
                label={review ? "Close review" : "Exit puzzle"}
                icon={X}
                act={reset}
              />
            ) : pending ? (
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
            ) : end && !g.resigned && !g.online?.timeout ? (
              <button className="quiet" onClick={() => open("score")}>
                Score <ChevronRight />
              </button>
            ) : (
              <button
                className="quiet"
                aria-label={"New game, " + sizeLabel(p.size) + " board"}
                onClick={() => open("new")}
              >
                {sizeLabel(p.size)} <ChevronDown />
              </button>
            )}
          </div>
          <Board
            p={p}
            move={move}
            finish={finish}
            locked={locked}
            territory={p.passes === 2 ? tally.territory : undefined}
            hint={hint?.move}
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
              <input
                type="range"
                min={0}
                max={g.pos.moves.length}
                value={review.index}
                aria-label="Review move"
                onChange={(e) => analyze(+e.target.value)}
              />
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
              <strong>{lesson && answer !== null ? "Solved" : turnText}</strong>
              {!lesson && <span className="move">Move {p.moves.length}</span>}
            </div>
            {lesson ? (
              <>
                <button className="plain" onClick={() => open("puzzles")}>
                  Puzzles
                </button>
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
                <Icon
                  label="Ask Moku"
                  icon={Lightbulb}
                  act={guide}
                  disabled={p.passes === 2}
                />
                <button className="plain" onClick={reset}>
                  Done
                </button>
              </>
            ) : (
              <>
                <div className="popup-wrap">
                  <button
                    className="material"
                    title={"Board material: " + finish}
                    aria-label={"Board material: " + finish}
                    onClick={() => toggle("material")}
                  >
                    <Surface finish={finish} />
                    <ChevronDown />
                  </button>
                  {pop === "material" && (
                    <div className="popup swatches">
                      {finishes.map((f) => (
                        <button
                          key={f}
                          onClick={() => {
                            localStorage.finish = f;
                            setFinish(f);
                            setPop(null);
                          }}
                          aria-pressed={finish === f}
                        >
                          <Surface finish={f} />
                          {f}
                          {finish === f && <Check />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <i />
                {end ? (
                  <button className="plain" onClick={() => analyze()}>
                    Review
                  </button>
                ) : (
                  <>
                    {!g.online && (
                      <button
                        className="plain"
                        onClick={undo}
                        disabled={!p.moves.length}
                      >
                        <Undo2 />
                        Undo
                      </button>
                    )}
                    <button
                      className="plain pass"
                      disabled={locked}
                      onClick={() => move(-1)}
                    >
                      Pass
                    </button>
                  </>
                )}
                <div className="popup-wrap">
                  <Icon
                    label="More"
                    icon={Ellipsis}
                    act={() => toggle("more")}
                  />
                  {pop === "more" && (
                    <div className="popup more">
                      <small>
                        Captures · Black {p.captures[0]} · White {p.captures[1]}
                      </small>
                      {!end && solo && (
                        <button disabled={locked} onClick={guide}>
                          <Lightbulb />
                          Ask Moku for a hint
                        </button>
                      )}
                      <button onClick={() => analyze()}>
                        <History />
                        Review game
                      </button>
                      <button onClick={() => open("new")}>
                        <Plus />
                        New game
                      </button>
                      {!end && (
                        <button
                          disabled={thinking || busy}
                          onClick={() => open("resign")}
                        >
                          <Flag />
                          Resign
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </section>
      </main>
      {panel && (
        <Drawer
          key={panel}
          title={panelTitle[panel]}
          close={() => open(null)}
          back={
            panel === "invite" || panel === "join"
              ? () => open("new")
              : ["rules", "profile", "puzzles"].includes(panel)
                ? () => open("menu")
                : undefined
          }
        >
          {panel === "menu" && (
            <>
              <Row icon={Plus} label="New game" act={() => open("new")} />
              <Row
                icon={Users}
                label="Invite a friend"
                act={() => open("invite")}
              />
              <Row
                icon={Grid3x3}
                label="Join a game"
                act={() => open("join")}
              />
              <Row icon={Puzzle} label="Puzzles" act={() => open("puzzles")} />
              <Row icon={History} label="Review game" act={() => analyze()} />
              <Row
                icon={ScanEye}
                label="Your progress"
                sub={level.rank}
                act={() => open("profile")}
              />
              <Row
                icon={BookOpen}
                label="How to play"
                act={() => open("rules")}
              />
            </>
          )}
          {panel === "new" && (
            <>
              {sizes}
              <Row
                label="Play with Moku"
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
              <h3>With friends</h3>
              {!games.some((x) => x.online && !finished(x)) && (
                <p>
                  No active matches. Invite a friend or use their code to join.
                </p>
              )}
              {gameList(games.filter((x) => x.online && !finished(x)))}
              <div className="actions">
                <button onClick={() => open("invite")}>Invite a friend</button>
                <button onClick={() => open("join")}>Join by code</button>
              </div>
              <h3>On this device</h3>
              {gameList(games.filter((x) => !x.online && !finished(x)))}
              {games.some(finished) && (
                <>
                  <h3>Completed</h3>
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
                player loses. Return in this browser to keep your seat.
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
          {err && <p role="alert">{err}</p>}
          {panel === "puzzles" && (
            <>
              <h3>Starter puzzles</h3>
              {starters.map((l) => (
                <Row
                  key={l.name}
                  label={l.name}
                  sub={l.task}
                  act={() => puzzle(l)}
                />
              ))}
              <h3>From your games</h3>
              {personal.map((l, i) => (
                <Row
                  key={i}
                  label={l.name}
                  sub={l.task}
                  act={() => puzzle(l)}
                />
              ))}
              {!personal.length && (
                <p>
                  Finish a game with a capture opportunity. Moku will bring that
                  position back for practice.
                </p>
              )}
            </>
          )}
          {panel === "profile" && (
            <>
              <h3>Practice rank · {level.rank}</h3>
              <p>
                Moku adjusts to your results on this device. Win to face a
                tougher game. Losses give you a little more room.
              </p>
              <p>
                Finish a game with Moku to earn a rank. Play at least twice as
                many turns as the board is wide. Lower kyu numbers mean stronger
                play.
              </p>
              <h3>
                {level.count} ranked {level.count === 1 ? "game" : "games"}
              </h3>
              <Row label="Practice with Moku" act={() => open("new")} />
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
              <h3>{result(g)}</h3>
              <p>
                Each stone and each square of surrounded territory counts as one
                point. Shared space is neutral.
              </p>
              {[1, 2].map((c) => (
                <p key={c}>
                  <b>
                    {color(c)} · {c === 1 ? tally.black : tally.white}
                  </b>
                  <br />
                  {p.board.filter((k) => k === c).length} stones +{" "}
                  {tally.territory.filter((k) => k === c).length} territory
                  {c === 2 ? " + 6½ for playing second" : ""}
                </p>
              ))}
              <button className="primary" onClick={() => analyze()}>
                Review game
              </button>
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
                Capture dead stones before passing. Two passes in a row end the
                game. Your stones and the empty points you surround count toward
                your area. White gets 6½ extra points for going second.
              </p>
              <Row label="Try a puzzle" act={() => open("puzzles")} />
            </>
          )}
        </Drawer>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

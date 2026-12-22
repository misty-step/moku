import { CoachingBudget } from "./CoachingBudget";
import { useState, useRef, useEffect, type ReactNode } from "react";
import {
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { Icon, Moku } from "./ui";
import { point, pointIndex } from "./geometry";
import { reason } from "./tactics";
import type { AskMoku } from "./useAsk";

const letters = "ABC";
// A search never proves certainty, so the ends read as "under 1%" and "over 99%".
const percent = (n: number) =>
  n < 0.005 ? "<1%" : n > 0.995 ? ">99%" : Math.round(n * 100) + "%";
const half = (n: number) => {
  const r = Math.round(Math.abs(n) * 2) / 2;
  return (r % 1 ? Math.floor(r) + "½" : String(r)).replace(/^0½$/, "½");
};
const amount = (n: number) =>
  half(n) === "½"
    ? "half a point"
    : half(n) + (half(n) === "1" ? " point" : " points");
/** Black +3½, White +2 or Even: who leads and by how many points. */
const margin = (score: number) =>
  Math.abs(score) < 0.25
    ? "Even"
    : (score > 0 ? "Black +" : "White +") + half(score);

/** Render coach prose with interactive board coordinates (identical innerText,
 * trailing punctuation bound with nowrap so commas never orphan on a new line). */
function LinkedProse({
  text,
  size,
  activePoint,
  onHover,
  onSelect,
}: {
  text: string;
  size: number;
  activePoint: number | null;
  onHover: (i: number | null) => void;
  onSelect: (i: number) => void;
}) {
  const parts: ReactNode[] = [];
  const re = /\b([A-HJ-T](?:1[0-9]|[1-9]))([.,;:!?)'"”’]*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const idx = pointIndex(match[1], size);
    if (idx === null) continue;
    if (match.index > last) parts.push(text.slice(last, match.index));
    const token = match[1];
    const punct = match[2] ?? "";
    parts.push(
      <span key={match.index + "-" + token} className="coord-wrap">
        <button
          type="button"
          className={"coord-ref" + (activePoint === idx ? " active" : "")}
          onMouseEnter={() => onHover(idx)}
          onMouseLeave={() => onHover(null)}
          onFocus={() => onHover(idx)}
          onBlur={() => onHover(null)}
          onClick={() => onSelect(idx)}
        >
          {token}
        </button>
        {punct}
      </span>,
    );
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}

/** Moku's read of the position on the board: the engine's candidates,
 * interactive step-by-step variation playback, streaming coach advice, and
 * synchronized coordinate highlighting with the board. */
export function Insight({
  dialogue,
  read,
  failed,
  size,
  mover,
  pick,
  choose,
  land,
  setLand,
  gloss: told,
  coaching,
  onOpenAccount,
  steps,
  step,
  playing,
  onStep,
  onTogglePlay,
  activePoint,
  onHoverPoint,
  onSelectPoint,
  retry,
  close,
  position,
  hinting,
}: AskMoku["panel"] & { onOpenAccount: () => void; hinting: boolean }) {
  const {
    thread: { active, pending, error, errorCode, history },
    base,
    ask,
    show,
  } = dialogue;
  const gloss = told?.text;
  const glossNotice = told?.notice;
  /** The coach is looking at this position and hasn't streamed text yet. */
  const considering = !!told && !told.done && !told.text;
  const streaming = !!told && !told.done && !!told.text;
  const [question, setQuestion] = useState("");
  const panel = useRef<HTMLElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const paywalled =
    (coaching?.plan === "free" && coaching.freeRemaining <= 0) ||
    glossNotice?.code === "paywall" ||
    errorCode === "paywall";
  const fairUseReached =
    glossNotice?.code === "fair_use" || errorCode === "fair_use";
  useEffect(() => {
    if (dialogue.reviewing) {
      if (panel.current) panel.current.scrollTop = 0;
    } else if (pending || error)
      form.current?.scrollIntoView({ block: "nearest" });
    else if (panel.current) {
      panel.current.scrollTop = 0;
      if (active && matchMedia("(max-width:639px)").matches)
        panel.current.closest(".table")?.scrollIntoView({ block: "start" });
    }
  }, [active, pending, error, dialogue.summary, dialogue.reviewing]);
  const answering = considering || streaming;
  const askQuestion = (q: string, force?: number[]) => {
    if (answering || !q.trim()) return;
    void ask(q.trim(), force);
    setQuestion("");
  };
  const best = read?.lines[0];
  const chosen = read?.lines[pick] ?? best;
  const prefix = active?.forced[pick] ?? (chosen ? [chosen.move] : []);
  const sign = mover === 1 ? 1 : -1;
  // A hint is one move and one reason; everything else is a tap away.
  const hint = hinting && !active;
  const ahead =
    best && read?.lines[1] ? sign * (best.score - read.lines[1].score) : 0;
  const behind = read?.game && best ? sign * (best.score - read.game.score) : 0;
  const winner = (lead: number) => (lead > 0 ? "Black" : "White");
  const totalSteps = steps.length;
  return (
    <aside
      ref={panel}
      className="insight"
      aria-label="Moku’s read"
      aria-busy={!read && !failed}
    >
      <header>
        {active ? (
          <button className="return-read" onClick={() => show()}>
            <ChevronLeft /> Original read
          </button>
        ) : (
          <h3>Moku’s read</h3>
        )}
        {!!read?.lines.length && !pending && !paywalled && !fairUseReached && (
          <button
            className="jump-follow"
            onClick={() => {
              form.current?.scrollIntoView({ block: "center" });
              form.current
                ?.querySelector("input")
                ?.focus({ preventScroll: true });
            }}
          >
            Ask more
          </button>
        )}
        <Icon label="Close Moku’s read" icon={X} act={close} />
      </header>
      {failed ? (
        <>
          <p>Moku can’t reach the engine right now.</p>
          <button className="plain tinted" onClick={retry}>
            Try again
          </button>
        </>
      ) : !read ? (
        <div className="reading-live" role="status" aria-live="polite">
          <div className="thinking-head">
            <Moku mood="thinking" />
            <div>
              <strong>Reading the board…</strong>
              <small>Exploring the strongest continuations</small>
            </div>
          </div>
          <div className="shimmer-lines" aria-hidden>
            <i />
            <i />
            <i />
          </div>
        </div>
      ) : (
        <>
          {active ? (
            <div className="answer" aria-live="polite">
              <p className="question">{active.question}</p>
              <p>
                {active.text ? (
                  <LinkedProse
                    text={active.text}
                    size={size}
                    activePoint={activePoint}
                    onHover={onHoverPoint}
                    onSelect={onSelectPoint}
                  />
                ) : (
                  "KataGo found this line, but the coach couldn’t explain it. Try asking again."
                )}
              </p>
            </div>
          ) : hint && best ? (
            <div className="hint-first">
              <p className="lead">
                Try <b>{point(best.move, size)}</b>
              </p>
              {!gloss && !considering && (
                <p className="why">{reason(position, best.move, ahead)}</p>
              )}
              {glossNotice?.code === "unverified" && steps.length > 1 && (
                <p className="why">
                  KataGo’s line:{" "}
                  {steps
                    .slice(0, 5)
                    .map(
                      (s) =>
                        (s.color === 1 ? "Black " : "White ") +
                        point(s.move, size),
                    )
                    .join(", ")}
                  .
                </p>
              )}
            </div>
          ) : (
            <p className="lead">
              {Math.abs(read.score) < 0.25
                ? "The score is even."
                : `${read.score > 0 ? "Black" : "White"} leads by about ${amount(read.score)}.`}
            </p>
          )}
          {!active &&
            !dialogue.summary &&
            !dialogue.reviewing &&
            (gloss ? (
              <p
                className={"gloss" + (streaming ? " streaming" : "")}
                aria-live="polite"
              >
                <LinkedProse
                  text={gloss}
                  size={size}
                  activePoint={activePoint}
                  onHover={onHoverPoint}
                  onSelect={onSelectPoint}
                />
                {streaming && <span className="stream-caret" aria-hidden />}
              </p>
            ) : (
              considering && (
                <div className="gloss waiting" role="status" aria-live="polite">
                  <Moku mood="thinking" />
                  <span>
                    {told?.status || "Moku is reading this position…"}
                  </span>
                </div>
              )
            ))}
          {coaching &&
            coaching.plan !== "free" &&
            (!fairUseReached || dialogue.summary) && (
              <div className="game-review">
                <button
                  type="button"
                  className="plain tinted"
                  disabled={
                    answering ||
                    !!pending ||
                    dialogue.moves < 3 ||
                    fairUseReached
                  }
                  onClick={dialogue.review}
                >
                  {dialogue.reviewing
                    ? "Thinking…"
                    : "Coach me on the game so far"}
                </button>
                {dialogue.moves < 3 && (
                  <small>Available after three moves.</small>
                )}
                {dialogue.summary && (
                  <p className="gloss" aria-live="polite">
                    <LinkedProse
                      text={dialogue.summary}
                      size={size}
                      activePoint={activePoint}
                      onHover={onHoverPoint}
                      onSelect={onSelectPoint}
                    />
                  </p>
                )}
              </div>
            )}
          {(() => {
            const lines = (
              <>
                <ol className="reads">
                  {read.lines.map((l, i) => (
                    <li key={i}>
                      <button
                        aria-pressed={i === pick}
                        className={
                          activePoint === l.move ? "synced-row" : undefined
                        }
                        onClick={() => choose(i)}
                        onMouseEnter={() => l.move >= 0 && onHoverPoint(l.move)}
                        onMouseLeave={() => onHoverPoint(null)}
                        onFocus={() => l.move >= 0 && onHoverPoint(l.move)}
                        onBlur={() => onHoverPoint(null)}
                      >
                        <b>{letters[i]}</b>
                        <strong>
                          {active
                            ? active.forced[i]
                                .map((m) => point(m, size))
                                .join(" → ")
                            : point(l.move, size)}
                        </strong>
                        <span>{margin(l.score)}</span>
                      </button>
                    </li>
                  ))}
                </ol>
                {chosen && totalSteps > 0 && (
                  <div
                    className="variation-player"
                    role="region"
                    aria-label={`Path ${letters[read.lines.indexOf(chosen)]} playback`}
                  >
                    <div className="variation-bar">
                      <span className="variation-title">
                        <b>Path {letters[read.lines.indexOf(chosen)]}</b>
                        <small>
                          {step === 0 ? "Start" : `${step} / ${totalSteps}`}
                        </small>
                      </span>
                      <div className="variation-controls">
                        <button
                          type="button"
                          className="step-btn"
                          aria-label={
                            playing ? "Pause variation" : "Play variation"
                          }
                          title={playing ? "Pause" : "Play"}
                          onClick={onTogglePlay}
                        >
                          {playing ? <Pause /> : <Play />}
                        </button>
                        <button
                          type="button"
                          className="step-btn"
                          aria-label="Previous variation move"
                          title="Previous step"
                          disabled={step <= 0}
                          onClick={() => onStep(step - 1)}
                        >
                          <ChevronLeft />
                        </button>
                        <button
                          type="button"
                          className="step-btn"
                          aria-label="Next variation move"
                          title="Next step"
                          disabled={step >= totalSteps}
                          onClick={() => onStep(step + 1)}
                        >
                          <ChevronRight />
                        </button>
                        <button
                          type="button"
                          className="step-btn"
                          aria-label="Reset variation"
                          title="Reset"
                          disabled={step === 0 && !playing}
                          onClick={() => onStep(0)}
                        >
                          <RotateCcw />
                        </button>
                      </div>
                    </div>
                    <div className="pv pv-steps" role="list">
                      {steps.map((s) => {
                        const isCurrent = step === s.num;
                        const isPlayed = s.num <= step;
                        const isSynced = s.move >= 0 && activePoint === s.move;
                        return (
                          <button
                            key={s.num}
                            type="button"
                            role="listitem"
                            className={
                              "pv-step" +
                              (isCurrent
                                ? " current"
                                : isPlayed
                                  ? " played"
                                  : "") +
                              (isSynced ? " synced" : "")
                            }
                            aria-current={isCurrent ? "step" : undefined}
                            aria-label={`Step ${s.num}: ${s.color === 1 ? "Black" : "White"} ${point(s.move, size)}`}
                            onClick={() => {
                              onStep(s.num);
                              if (s.move >= 0) onSelectPoint(s.move);
                            }}
                            onMouseEnter={() =>
                              s.move >= 0 && onHoverPoint(s.move)
                            }
                            onMouseLeave={() => onHoverPoint(null)}
                            onFocus={() => s.move >= 0 && onHoverPoint(s.move)}
                            onBlur={() => onHoverPoint(null)}
                          >
                            <i
                              className={"stone-dot c" + s.color}
                              aria-hidden
                            />
                            <span className="step-num">{s.num}</span>
                            <span>{point(s.move, size)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            );
            return hint ? (
              <details className="other-moves">
                <summary>Other moves and what follows</summary>
                {lines}
              </details>
            ) : (
              lines
            );
          })()}
          {read.pass !== undefined && !read.game?.final && (
            <p className="played">
              With no stones marked dead after a pass: {winner(read.pass)} would
              win by {half(read.pass)}.
            </p>
          )}
          {read.game?.final ? (
            <p className="played">
              In the game: <b>Pass</b>, which ended it.{" "}
              {winner(read.game.score)} won by {half(read.game.score)}. The
              lines are ways to play on.
            </p>
          ) : (
            read.game &&
            best && (
              <p className="played">
                {read.game.move === best.move ? (
                  <>
                    The game move, <b>{point(best.move, size)}</b>, was Moku’s
                    first choice.
                  </>
                ) : (
                  <>
                    In the game: <b>{point(read.game.move, size)}</b>,{" "}
                    {margin(read.game.score)}.{" "}
                    {behind >= 0.75
                      ? `That is about ${amount(behind)} behind A.`
                      : "That is as good as A."}
                  </>
                )}
              </p>
            )
          )}
          {base?.lines.length && best ? (
            paywalled || fairUseReached ? null : (
              <form
                ref={form}
                className="follow"
                onSubmit={(e) => {
                  e.preventDefault();
                  e.currentTarget.querySelector("input")?.blur();
                  askQuestion(question);
                }}
              >
                {pending ? (
                  <p role="status">
                    {dialogue.reviewing
                      ? "Finding the biggest turns in your game…"
                      : `Reading “${pending}” with KataGo…`}
                  </p>
                ) : (
                  <>
                    <div className="prompts">
                      {base.game && base.game.move !== base.lines[0].move ? (
                        <button
                          type="button"
                          disabled={answering}
                          onClick={() =>
                            askQuestion(
                              "Why not " + point(base.game!.move, size) + "?",
                              [base.game!.move],
                            )
                          }
                        >
                          Why not {point(base.game.move, size)}?
                        </button>
                      ) : (
                        base.lines[1] && (
                          <button
                            type="button"
                            disabled={answering}
                            onClick={() =>
                              askQuestion(
                                "What if I play " +
                                  point(base.lines[1].move, size) +
                                  "?",
                                [base.lines[1].move],
                              )
                            }
                          >
                            Why not {point(base.lines[1].move, size)}?
                          </button>
                        )
                      )}
                      {chosen && (
                        <button
                          type="button"
                          disabled={answering}
                          onClick={() =>
                            askQuestion(
                              "How can they answer " +
                                prefix.map((m) => point(m, size)).join(" → ") +
                                "?",
                              prefix,
                            )
                          }
                        >
                          Best reply?
                        </button>
                      )}
                    </div>
                    <div className="composer">
                      <input
                        onFocus={() =>
                          form.current?.scrollIntoView({ block: "nearest" })
                        }
                        aria-label="Ask a follow-up"
                        placeholder="What if I play…"
                        maxLength={180}
                        value={question}
                        onChange={(e) => setQuestion(e.target.value)}
                      />
                      <button
                        aria-label="Send question"
                        disabled={answering || !question.trim()}
                      >
                        <ArrowUp />
                      </button>
                    </div>
                    {error && (
                      <p className="follow-alert" role="alert">
                        {error}
                      </p>
                    )}
                    {!error && glossNotice?.text && (
                      <p className="follow-alert" role="status">
                        {glossNotice.text}
                      </p>
                    )}
                  </>
                )}
                {history.some((item) => item !== active) && (
                  <details>
                    <summary>Earlier questions</summary>
                    {history
                      .filter((item) => item !== active)
                      .map((item, i) => (
                        <button
                          type="button"
                          key={i}
                          onClick={() => show(item)}
                        >
                          {item.question}
                        </button>
                      ))}
                  </details>
                )}
              </form>
            )
          ) : null}
          <CoachingBudget
            coaching={coaching}
            surface="insight"
            onAccount={onOpenAccount}
          />
          {fairUseReached && <p role="status">{glossNotice?.text || error}</p>}
          {active ? (
            <small className="source">
              KataGo tried {read.visits} continuations · Practice only
            </small>
          ) : (
            <footer>
              <button
                className="plain tinted"
                aria-pressed={land}
                onClick={() => setLand(!land)}
              >
                {land ? "Hide territory" : "Show territory"}
              </button>
              <details>
                <summary title="Click for a plain-English explanation of this read">
                  KataGo tried {read.visits} continuations
                </summary>
                <p>
                  KataGo explored {read.visits} possible continuations. Black +
                  and White + show the estimated score lead in points; the
                  percentages below reflect strong play, not your personal odds.
                </p>
                <div
                  className="odds"
                  role="img"
                  aria-label={`Black ${percent(read.winrate)}, White ${percent(1 - read.winrate)}`}
                >
                  <i style={{ width: read.winrate * 100 + "%" }} />
                  <span>Black {percent(read.winrate)}</span>
                  <span>White {percent(1 - read.winrate)}</span>
                </div>
                <p>
                  Black’s chances by line:{" "}
                  {read.lines
                    .map((l, i) => letters[i] + " " + percent(l.winrate))
                    .join(" · ")}
                  {read.game &&
                    !read.game.final &&
                    " · Game " + percent(read.game.winrate)}
                </p>
                <a href="/docs/coach-eval-report">How Moku’s coach is tested</a>
              </details>
            </footer>
          )}
        </>
      )}
    </aside>
  );
}

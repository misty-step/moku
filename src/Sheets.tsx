// The small sheets that slide over the board. Each shows what it is given.
import { useState } from "react";
import { ArrowRightLeft, Check, Grid3x3, ScanEye, Users } from "lucide-react";
import type { CoachingStatus } from "./billing";
import { CoachingBudget } from "./CoachingBudget";
import { playVoice } from "./coachState";
import { rankLabel } from "./RankCheck";
import type { progress } from "./study";
import { sizeLabel } from "./study";
import { voices, type Voice } from "./teacher";
import type { Size } from "./types";
import { Moku, RankBadge, Row } from "./ui";

function Sizes({ size, pick }: { size: Size; pick: (n: Size) => void }) {
  return (
    <div className="choices" aria-label="Board size">
      {([9, 13, 19] as const).map((n) => (
        <button key={n} aria-pressed={n === size} onClick={() => pick(n)}>
          {sizeLabel(n)}
        </button>
      ))}
    </div>
  );
}

export interface Setup {
  side: 1 | 2;
  handicap: number;
  komi: number;
}
export const evenSetup: Setup = { side: 1, handicap: 0, komi: 6.5 };

/** Colour, handicap and komi: folded away, because most games are even. */
function Options({
  setup,
  change,
  size,
}: {
  setup: Setup;
  change: (s: Setup) => void;
  size: Size;
}) {
  const custom =
    setup.side !== 1 || setup.handicap > 0 || setup.komi !== evenSetup.komi;
  const note = [
    "You play " + (setup.side === 1 ? "Black" : "White"),
    setup.handicap ? setup.handicap + " handicap" : "no handicap",
    "komi " + String(setup.komi).replace(".5", "½").replace(/^0½/, "½"),
  ].join(" · ");
  return (
    <details className="setup">
      <summary>
        <span>Colour, handicap and komi</span>
        <small>{note}</small>
      </summary>
      <div className="choices" role="group" aria-label="Your colour">
        {([1, 2] as const).map((c) => (
          <button
            key={c}
            aria-pressed={setup.side === c}
            onClick={() => change({ ...setup, side: c })}
          >
            <span className={"stone c" + c} />
            {c === 1 ? "Black" : "White"}
          </button>
        ))}
      </div>
      <label>
        Handicap stones for Black
        <select
          value={setup.handicap}
          onChange={(e) => {
            const handicap = +e.target.value;
            change({ ...setup, handicap, komi: handicap ? 0.5 : 6.5 });
          }}
        >
          <option value={0}>None</option>
          {[2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label>
        Komi (points added for White)
        <select
          value={setup.komi}
          onChange={(e) => change({ ...setup, komi: +e.target.value })}
        >
          <option value={6.5}>6½ (usual)</option>
          <option value={7.5}>7½</option>
          <option value={0.5}>½</option>
        </select>
      </label>
      {custom && (
        <p>
          {setup.handicap || setup.komi !== 6.5
            ? "Handicap or changed komi games don’t move your rank. "
            : ""}
          {setup.handicap
            ? `${size}×${size} with ${setup.handicap} stones: White moves first.`
            : ""}
        </p>
      )}
    </details>
  );
}

export function NewGame({
  setup,
  change,
  size,
  pick,
  grade,
  start,
  invite,
  join,
}: {
  setup: Setup;
  change: (s: Setup) => void;
  size: Size;
  pick: (n: Size) => void;
  grade: number;
  start: (mode: "solo" | "local") => void;
  invite: () => void;
  join: () => void;
}) {
  return (
    <>
      <Sizes size={size} pick={pick} />
      <Row
        lead={<Moku />}
        label={
          <>
            Play with Moku <RankBadge grade={grade} />
          </>
        }
        sub={`A teaching game. You play ${setup.side === 1 ? "Black" : "White"}.`}
        act={() => start("solo")}
      />
      <Row
        icon={Users}
        label="Play a friend"
        sub="They scan a code or open your link."
        act={() => invite()}
      />
      <Row icon={Grid3x3} label="Join a game" act={() => join()} />
      <Row
        icon={ArrowRightLeft}
        label="Pass & Play"
        sub="Share this board with a friend."
        act={() => start("local")}
      />
      <Options setup={setup} change={change} size={size} />
      <p>Your current game stays in Games.</p>
    </>
  );
}

export function Invite({
  setup,
  change,
  size,
  pick,
  busy,
  connect,
  join,
}: {
  setup: Setup;
  change: (s: Setup) => void;
  join: () => void;
  size: Size;
  pick: (n: Size) => void;
  busy: boolean;
  connect: (mode: "live" | "correspondence") => void;
}) {
  return (
    <>
      <Sizes size={size} pick={pick} />
      <p>
        Choose how long each turn lasts, then show your friend the code to scan
        or send them the link. You’ll play{" "}
        {setup.side === 1 ? "Black" : "White"}.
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
      <Options setup={setup} change={change} size={size} />
      <Row icon={Grid3x3} label="Join a game instead" act={join} />
      <p>
        The clock starts when your friend joins. If time runs out, that player
        loses. Return in this browser, or sign in on another device, to keep
        your seat.
      </p>
    </>
  );
}

export function Join({
  busy,
  join,
  invited = "",
}: {
  busy: boolean;
  join: (code: string) => void;
  invited?: string;
}) {
  const [code, setCode] = useState(invited);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        join(code);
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
      <p>You take the other colour. Joining starts the clock.</p>
      <button type="submit" className="primary" disabled={busy}>
        Join game
      </button>
    </form>
  );
}

export function VoiceSheet({
  voice,
  coaching,
  choose,
  account,
}: {
  voice: Voice;
  coaching?: CoachingStatus;
  choose: (voice: Voice) => void;
  account: () => void;
}) {
  return (
    <>
      <div className="portrait">
        <Moku mood={voice === "silent" ? "asleep" : "pleased"} />
        <p>
          Choose when Moku speaks during play. You can still ask at any time.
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
              v.id !== playVoice(v.id, coaching)
            }
            className="option"
            onClick={() => {
              choose(v.id);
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
      <CoachingBudget surface="voice" coaching={coaching} onAccount={account} />
      <a className="eval-link" href="/docs/coach-eval-report">
        How Moku’s coach is tested
      </a>
    </>
  );
}

export function Profile({
  rank,
  level,
  placed,
  findRank,
  knowRank,
  newGame,
}: {
  knowRank: () => void;
  rank: string;
  level: ReturnType<typeof progress>;
  /** Whether a rank check set the starting point. */
  placed: boolean;
  findRank: () => void;
  newGame: () => void;
}) {
  return (
    <>
      <div className="portrait">
        <Moku />
        <div>
          <h3>{rank}</h3>
          <p>
            {placed && !level.games
              ? "From your five-position rank check."
              : level.games
                ? `From ${level.games} finished ${level.games === 1 ? "game" : "games"} with Moku.`
                : "Finish a game with Moku to earn a rank."}
          </p>
        </div>
      </div>
      <Row icon={ScanEye} label={rankLabel} act={findRank} />
      <Row icon={Check} label="I know my rank" act={knowRank} />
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
        Moku’s moves come from KataGo, a neural-network Go engine. It plays the
        way people of a chosen rank play, from 30 kyu to 9 dan, and sits one
        stone above you. At every rank the aim is the same: Moku wins about six
        games in ten, and you win about four.
      </p>
      <p>
        Win and Moku steps up. Lose and it eases off, so the record above
        settles near that balance. Early games move your rank in large steps,
        later ones in small ones. A game counts once it runs twice as many moves
        as the board is wide.
      </p>
      <Row label="Play with Moku" act={newGame} />
    </>
  );
}

export function Rules({ puzzles }: { puzzles: () => void }) {
  return (
    <>
      <h3>Surround more of the board</h3>
      <p>
        Black plays first. Take turns placing one stone on an empty
        intersection. Try a corner to start.
      </p>
      <h3>Keep a way out</h3>
      <p>
        Adjacent empty points are liberties. Stones connected along the lines
        share them. Take the last liberty and you capture the whole group.
      </p>
      <p>
        You can’t leave your stones without liberties or recreate a previous
        board. A group with two separate enclosed spaces, called eyes, can’t be
        captured.
      </p>
      <h3>Count the board</h3>
      <p>
        When both players pass in a row, counting starts: tap groups to mark them dead or resume play. In online
        friend games, capture dead stones before passing. Your stones and the
        empty points you surround count toward your area. White gets 6½ extra
        points for going second.
      </p>
      <Row label="Try a puzzle" act={puzzles} />
    </>
  );
}

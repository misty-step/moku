import { useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { puzzleStarts, useSolved } from "./library";
import { minimum, skillMap } from "./skills";
import type { Game } from "./types";
import "./skills.css";

type Axis = ReturnType<typeof skillMap>[number];
function point(i: number, score: number) {
  const angle = (i * Math.PI * 2) / 5;
  return [
    170 + 18 * score * Math.sin(angle),
    122 - 18 * score * Math.cos(angle),
  ];
}

function Radar({ axes }: { axes: Axis[] }) {
  const ready = axes.every((a) => a.score !== null);
  return (
    <svg className="skill-radar" viewBox="0 0 340 226" aria-hidden="true">
      <g fill="none" stroke="var(--line)">
        {[1, 2, 3, 4, 5].map((n) => (
          <polygon key={n} points={axes.map((_, i) => point(i, n)).join(" ")} />
        ))}
        {axes.map(({ name }, i) => (
          <line
            key={name}
            x1="170"
            y1="122"
            x2={point(i, 5)[0]}
            y2={point(i, 5)[1]}
          />
        ))}
      </g>
      {ready && (
        <polygon
          className="skill-area"
          points={axes.map((a, i) => point(i, a.score!)).join(" ")}
        />
      )}
      {axes.map(({ name, score }, i) => {
        const [x, y] = [
          [170, 17],
          [264, 96],
          [234, 220],
          [106, 220],
          [76, 96],
        ][i];
        const dot = score === null ? null : point(i, score);
        return (
          <g key={name}>
            <text
              x={x}
              y={y}
              textAnchor={i === 1 ? "start" : i === 4 ? "end" : "middle"}
            >
              {name}
            </text>
            {dot && (
              <>
                {!ready && (
                  <line
                    x1="170"
                    y1="122"
                    x2={dot[0]}
                    y2={dot[1]}
                    stroke="var(--accent)"
                    strokeWidth="2"
                  />
                )}
                <circle cx={dot[0]} cy={dot[1]} r="4" fill="var(--accent)" />
              </>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function count(n: number, word: string) {
  return n + " " + word + (n === 1 ? "" : "s");
}

function evidence({ source, total, score, games, hits }: Axis) {
  if (source === "puzzle") {
    const puzzles = count(total, "puzzle");
    return score === null
      ? puzzles + " with a first try recorded"
      : hits + " of " + puzzles + " on the first try";
  }
  const played = count(games, "game");
  if (score === null)
    return (
      count(total, source === "contact" ? "contact move" : "checked move") +
      " in " +
      played
    );
  const outcome =
    source === "contact" ? "kept 2+ liberties" : "below the loss limit";
  return `${hits} of ${total} ${outcome} · ${played}`;
}

function Measure({ axis }: { axis: Axis }) {
  const { name, source, score, gamesNeeded, needed } = axis;
  const unit = source === "puzzle" ? "puzzle" : "move";
  const need = [
    gamesNeeded && count(gamesNeeded, "more game"),
    needed && count(needed, "more " + unit),
  ]
    .filter(Boolean)
    .join(" and ");
  return (
    <div className="skill-row">
      <dt>{name}</dt>
      {score === null ? (
        <dd className="skill-need">Needs {need}</dd>
      ) : (
        <dd className="skill-value">
          <span aria-hidden="true">
            <i style={{ width: score * 20 + "%" }} />
          </span>
          {score.toFixed(1)}
        </dd>
      )}
      <dd className="skill-sample">{evidence(axis)}</dd>
    </div>
  );
}
export function SkillMap({ games }: { games: Game[] }) {
  const { solved } = useSolved();
  const axes = useMemo(
    () => skillMap(games, solved, puzzleStarts()),
    [games, solved],
  );
  const ready = axes.filter((a) => a.score !== null).length;
  return (
    <section className="skill-map" aria-label="Go skill map">
      <h3>
        Go skill map <span>{ready ? "Out of 5" : "Uncalibrated"}</span>
      </h3>
      <Radar axes={axes} />
      <dl>
        {axes.map((axis) => (
          <Measure key={axis.name} axis={axis} />
        ))}
      </dl>
      <details>
        <summary>
          How scores work <ChevronDown aria-hidden="true" />
        </summary>
        <p>
          Multiply each fraction by five to get the score. Blank spokes need
          more evidence. Your rank is separate.
        </p>
        <p>
          Each game score needs {minimum.moves} qualifying moves across at least{" "}
          {minimum.games} finished games. Passes and shared boards don’t count.
        </p>
        <p>
          <strong>Liberties.</strong> In games with Moku or friends, how often
          did your group keep at least two liberties when you played next to an
          opponent without capturing? A deliberate sacrifice counts against this
          rate.
        </p>
        <p>
          <strong>Opening and later play.</strong> KataGo checks your move when
          Moku replies. A loss of two points or six percentage points of winning
          chance reaches the limit. The first ten turns, counting both players,
          form the opening.
        </p>
        <p>
          <strong>Capture and life &amp; death.</strong> Finish{" "}
          {minimum.puzzles} puzzles per theme. We count how many you solved on
          the first try without a hint in “Atari and capture” and “Life and
          death”. Signed-in players can finish on another device.
        </p>
        <p>
          Older games still count for liberties. We skip missing engine checks
          and puzzles with no record of the first try.
        </p>
      </details>
    </section>
  );
}

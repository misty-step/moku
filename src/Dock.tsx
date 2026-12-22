// The row under the board: whose turn, what was captured, and what you can do.
import {
  BookOpen,
  ChevronDown,
  Ellipsis,
  Flag,
  History,
  Lightbulb,
  RotateCcw,
  ScanEye,
  Undo2,
  Users,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { CoordinatesIcon, PassIcon } from "./BoardIcons";
import { Materials, type Look } from "./look";
import { Surface } from "./materials";
import { rankLabel } from "./RankCheck";
import type { Position } from "./types";
import { Icon, Popup } from "./ui";

export function Dock({
  p,
  turn,
  note,
  over,
  captures,
  coordinates,
  toggleCoordinates,
  children,
}: {
  p: Position;
  turn: string;
  note?: string;
  over: boolean;
  captures: boolean;
  coordinates: boolean;
  toggleCoordinates: () => void;
  children: ReactNode;
}) {
  return (
    <div className="dock">
      <div className="state">
        {!over && <span className={"stone c" + p.turn} />}
        <div>
          <strong>{turn}</strong>
          {note && <span className="move">{note}</span>}
        </div>
        {captures && (
          <div
            role="group"
            className="captures"
            aria-label="Captures"
            title="Captures by Black and White"
          >
            <small>Captures</small>
            {(["Black", "White"] as const).map((name, i) => (
              <span
                key={name}
                aria-label={name + " captured " + p.captures[i]}
                role="img"
              >
                <i className={"stone c" + (i + 1)} />
                {p.captures[i]}
              </span>
            ))}
          </div>
        )}
      </div>
      <button
        className="coordinate-toggle"
        aria-pressed={coordinates}
        title="Board coordinates"
        aria-label="Board coordinates"
        onClick={toggleCoordinates}
      >
        <CoordinatesIcon />
      </button>
      {children}
    </div>
  );
}

/** The board and room swatches, one tap from play. */
export function LookButton({ look }: { look: Look }) {
  const label = "Board and room: " + look.finish;
  return (
    <>
      <Popup
        className="look"
        wrap="anchor-dock"
        trigger={(toggle) => (
          <button
            className="material"
            title={label}
            aria-label={label}
            onClick={toggle}
          >
            <Surface finish={look.finish} />
            <ChevronDown />
          </button>
        )}
      >
        {() => <Materials look={look} />}
      </Popup>
      <i />
    </>
  );
}

export function PlayActions({
  p,
  locked,
  undo,
  pass,
  ask,
  leave,
  review,
  findRank,
  habits,
  friend,
  resign,
}: {
  friend: () => void;
  p: Position;
  locked: boolean;
  /** Absent in friend games, where a stone stays where it was played. */
  undo?: () => void;
  pass: () => void;
  /** Only against Moku: no help in a game between people. */
  ask?: () => void;
  /** While a line nobody played is on the board: put the game itself back. */
  leave?: () => void;
  review: () => void;
  findRank: () => void;
  habits: () => void;
  resign?: () => void;
}) {
  // A thumb slips; a second tap confirms a pass on touch screens and phones.
  const [sure, setSure] = useState(false);
  useEffect(() => setSure(false), [p.moves.length]);
  useEffect(() => {
    if (!sure) return;
    const timer = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(timer);
  }, [sure]);
  return (
    <>
      {leave && (
        <button className="primary" onClick={leave}>
          <Undo2 />
          Back to game
        </button>
      )}
      {undo && !leave && (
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
      {!leave && (
        <button
          className={"plain pass" + (sure ? " tinted" : "")}
          title={sure ? "Tap again to pass" : "Pass turn"}
          disabled={locked}
          onClick={() => {
            if (
              !sure &&
              matchMedia("(pointer: coarse), (max-width: 639px)").matches
            )
              return setSure(true);
            setSure(false);
            pass();
          }}
        >
          <PassIcon />
          {sure ? "Confirm" : "Pass"}
        </button>
      )}
      <Popup
        className="more"
        trigger={(toggle) => <Icon label="More" icon={Ellipsis} act={toggle} />}
      >
        {(close) => (
          <div onClick={close}>
            <small>
              Captures · Black {p.captures[0]} · White {p.captures[1]}
            </small>
            {ask && (
              <button disabled={locked} onClick={ask}>
                <Lightbulb />
                Ask Moku for a hint
              </button>
            )}
            <button onClick={review}>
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
            <button onClick={friend}>
              <Users />
              Play a friend
            </button>
            <button disabled={!resign} onClick={resign}>
              <Flag />
              Resign
            </button>
          </div>
        )}
      </Popup>
    </>
  );
}

export function EndActions({
  score,
  review,
  rematch,
}: {
  /** Absent when nobody counted: a resignation or lost on time. */
  score?: () => void;
  review: () => void;
  rematch?: () => void;
}) {
  return (
    <>
      {score && (
        <button className="plain" onClick={score}>
          Score
        </button>
      )}
      <button className="plain" onClick={review}>
        Review
      </button>
      {rematch && (
        <button className="plain tinted" onClick={rematch}>
          <RotateCcw />
          Rematch
        </button>
      )}
    </>
  );
}

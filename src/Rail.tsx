import { useState } from "react";
import {
  BookOpen,
  Check,
  Grid3x3,
  Layers,
  Maximize,
  Minimize,
  Puzzle,
  SlidersHorizontal,
  UserRound,
  UserRoundCheck,
  Volume2,
  VolumeX,
} from "lucide-react";
import { themes, type Look, type Theme } from "./look";
import { silence, silent, sound } from "./sound";
import { Icon, Mark, Popup } from "./ui";

export type Space = "play" | "learn" | "puzzles";

/** The fixed navigation: spaces and boards, then sound, theme and account. */
export function Rail({
  at,
  visit,
  toggleSheet,
  waiting,
  look,
  synced,
  accountNote,
  account,
  full,
  fullscreen,
}: {
  /** The space or sheet the player is in. */
  at: Space | "games" | "settings";
  visit: (space: Space) => void;
  toggleSheet: (sheet: "games" | "settings") => void;
  /** Friend games waiting for this player. */
  waiting: number;
  look: Look;
  synced: boolean;
  accountNote: string;
  account: () => void;
  full: boolean;
  fullscreen: () => void;
}) {
  const [mute, setMute] = useState(silent);
  function toggleMute() {
    silence(!mute);
    setMute(!mute);
    if (mute) sound("black");
  }
  return (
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
          pressed={at === "play"}
          act={() => visit("play")}
        >
          Play
        </Icon>
        <Icon
          label="Puzzles"
          icon={Puzzle}
          pressed={at === "puzzles"}
          act={() => visit("puzzles")}
        >
          Puzzles
        </Icon>
        <Icon
          label="Learn"
          icon={BookOpen}
          pressed={at === "learn"}
          act={() => visit("learn")}
        >
          Learn
        </Icon>
        <Icon
          label="Games"
          icon={Layers}
          pressed={at === "games"}
          act={() => toggleSheet("games")}
        >
          Games
          {waiting > 0 && <b className="badge">{waiting}</b>}
        </Icon>
        <Icon
          label="Settings"
          icon={SlidersHorizontal}
          pressed={at === "settings"}
          act={() => toggleSheet("settings")}
        >
          Settings
        </Icon>
      </nav>
      <div className="tools">
        <Icon
          label={mute ? "Unmute" : "Mute"}
          icon={mute ? VolumeX : Volume2}
          act={toggleMute}
        />
        <Popup
          className="theme"
          trigger={(toggle) => (
            <Icon
              label={"Theme: " + themes[look.theme].name}
              icon={themes[look.theme].icon}
              act={toggle}
            />
          )}
        >
          {(close) =>
            (Object.keys(themes) as Theme[]).map((k) => {
              const Glyph = themes[k].icon;
              return (
                <button
                  key={k}
                  aria-pressed={look.theme === k}
                  onClick={() => {
                    look.light(k);
                    close();
                  }}
                >
                  <Glyph />
                  {themes[k].name}
                  {look.theme === k && <Check />}
                </button>
              );
            })
          }
        </Popup>
        <button
          className={"account" + (synced ? " synced" : "")}
          aria-label={"Account: " + accountNote}
          title={accountNote}
          onClick={account}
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
  );
}

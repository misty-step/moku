// How the board, stones and room look: one place that remembers the choice,
// applies it to the page and offers the swatches.
import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import {
  StoneSwatch,
  Surface,
  finishes,
  stoneStyles,
  type Finish,
  type StoneStyle,
} from "./materials";
import { track } from "./signals";

export const themes = {
  auto: { name: "System", icon: Monitor },
  light: { name: "Light", icon: Sun },
  dark: { name: "Dark", icon: Moon },
};
export type Theme = keyof typeof themes;

const rooms = [
  { id: "paper", name: "Paper" },
  { id: "tatami", name: "Tatami" },
  { id: "clay", name: "Clay wall" },
  { id: "aizome", name: "Indigo cloth" },
  { id: "manaburn", name: "Manaburn" },
  { id: "sumi", name: "Ink wash" },
] as const;
type Room = (typeof rooms)[number]["id"];

/** A remembered choice, ignored when it is no longer on offer. */
export const stored = <T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
) =>
  allowed.includes(localStorage[key]) ? (localStorage[key] as T) : fallback;

export function useLook() {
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
  const [theme, setTheme] = useState<Theme>(() =>
    stored("theme", Object.keys(themes) as Theme[], "auto"),
  );
  useEffect(() => {
    const root = document.documentElement;
    Object.assign(root.dataset, { theme, room, stones });
    // The phone's own bar takes the colour of the page, also when the system
    // switches between light and dark while the board is open.
    const bar = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    )!;
    const tint = () => (bar.content = getComputedStyle(root).backgroundColor);
    tint();
    const system = matchMedia("(prefers-color-scheme: dark)");
    system.addEventListener("change", tint);
    return () => system.removeEventListener("change", tint);
  }, [theme, room, stones]);
  function choose(change: {
    finish?: Finish;
    room?: Room;
    stones?: StoneStyle;
  }) {
    if (change.finish) setFinish((localStorage.finish = change.finish));
    if (change.room) setRoom((localStorage.room = change.room));
    if (change.stones) setStones((localStorage.stones = change.stones));
    track("theme_changed", {
      board: change.finish ?? finish,
      room: change.room ?? room,
      stones: change.stones ?? stones,
    });
  }
  const light = (next: Theme) => setTheme((localStorage.theme = next));
  return { finish, stones, room, theme, choose, light };
}
export type Look = ReturnType<typeof useLook>;

export function Materials({ look }: { look: Look }) {
  return (
    <>
      <h4>Board</h4>
      <div className="swatches" role="group" aria-label="Board">
        {finishes.map((f) => (
          <button
            key={f}
            aria-label={f === "Manaburn" ? "Manaburn board" : f}
            aria-pressed={look.finish === f}
            onClick={() => look.choose({ finish: f })}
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
            aria-pressed={look.stones === s.id}
            onClick={() => look.choose({ stones: s.id })}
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
            aria-pressed={look.room === r.id}
            onClick={() => look.choose({ room: r.id })}
          >
            <span className="room-chip" data-room={r.id} />
            <span>{r.name}</span>
          </button>
        ))}
      </div>
    </>
  );
}

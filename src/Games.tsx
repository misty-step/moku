import { Plus } from "lucide-react";
import {
  color,
  finished,
  gameName,
  result,
  sizeLabel,
  timeLeft,
  yours,
} from "./study";
import type { Game } from "./types";
import { Mini, Row } from "./ui";

const playing = (g: Game) =>
  g.scoring
    ? "Scoring"
    : g.online
      ? !g.online.joined
        ? "Waiting for a friend"
        : (yours(g) ? "Your turn" : "Their turn") + " · " + timeLeft(g)
      : color(g.pos.turn) + " to play";

/** Every board in this library: your turn first, then the rest. */
export function Games({
  games,
  selected,
  choose,
  open,
}: {
  games: Game[];
  selected: string;
  choose: (g: Game) => void;
  open: (panel: "new" | "invite" | "join") => void;
}) {
  const active = games.filter((g) => !finished(g));
  const over = games.filter(finished);
  const turn = active.filter(yours);
  const list = (some: Game[]) =>
    some.map((g) => (
      <Row
        key={g.id}
        lead={<Mini pos={g.pos} />}
        label={gameName(g) + (g.online ? " · " + g.id : "")}
        selected={g.id === selected}
        note={yours(g) ? "Your turn" : undefined}
        sub={
          (finished(g) ? result(g) : playing(g)) +
          " · " +
          sizeLabel(g.pos.size) +
          " · Move " +
          g.pos.moves.length
        }
        act={() => choose(g)}
      />
    ));
  return (
    <>
      <button className="primary" onClick={() => open("new")}>
        <Plus />
        New game
      </button>
      {turn.length > 0 && (
        <>
          <h3>Your turn</h3>
          {list(turn)}
        </>
      )}
      <h3>In progress</h3>
      {list(active.filter((g) => !yours(g)))}
      {!active.some((g) => g.online) && (
        <p>No games with friends yet. Invite one, or join with their code.</p>
      )}
      <div className="actions">
        <button onClick={() => open("invite")}>Invite a friend</button>
        <button onClick={() => open("join")}>Join by code</button>
      </div>
      {over.length > 0 && (
        <>
          <h3>Finished</h3>
          {list(over)}
        </>
      )}
    </>
  );
}

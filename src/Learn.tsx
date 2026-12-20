import { LegalLinks } from "./LegalLinks";
import { useState } from "react";
import { ChevronLeft, ChevronRight, ArrowRight } from "lucide-react";
import { starters, type Puzzle } from "./study";
import { Mini } from "./ui";

const chapters = [
  {
    title: "The first stone",
    text: [
      "Go is a game of space. You play Black and move first. Take turns placing one stone on an empty crossing of two lines. Once played, a stone stays put unless it’s captured.",
      "Try a corner first. Two edges already shelter you there. To surround the same space in the middle, you’d need stones on all four sides.",
      "The aim is to finish with more of the board: your stones plus the empty points they enclose.",
    ],
  },
  {
    title: "Room to breathe",
    example: 0,
    text: [
      "Look at the white stone in the middle. It can breathe through the empty crossing directly below it. That point is called a liberty. Diagonals don’t count.",
      "When only one liberty remains, a stone is in atari. Fill its last liberty with a black stone and White comes off the board.",
      "Your own stones need air, too. You can’t take your last liberty unless the move captures opposing stones and opens space.",
    ],
  },
  {
    title: "Strength in numbers",
    example: 1,
    text: [
      "Stones of the same colour that touch along a line form a chain. They share every liberty. You have to surround the entire chain to take even one stone.",
      "At the edge, a stone has only three neighbours. In the corner, just two. Count the empty points next to this white pair and see how the edge helps Black.",
    ],
  },
  {
    title: "Two eyes",
    example: 2,
    text: [
      "An eye is an empty space safely enclosed by one group. With only one eye, your opponent could surround you and play inside to take the whole group.",
      "Make two separate eyes and the group can live. Your opponent can’t fill either one first: the other still gives your group a liberty. Here Black can split one long space in two.",
    ],
  },
  {
    title: "The fight that repeats",
    text: [
      "Sometimes a capture leaves the capturing stone with just one liberty. Taking it right back would put the board exactly as it was. This is called ko.",
      "In Moku you can’t recreate any earlier board position. Play elsewhere first. A threat in another corner might persuade your opponent to answer, changing the position so you can take back.",
    ],
  },
  {
    title: "Knowing when to pass",
    text: [
      "When you can’t see a way to gain space or protect a group, you can pass. That ends your turn, not the game. Your opponent can keep playing.",
      "Two passes in a row end play. Capture any trapped stones before you pass: Moku counts the board as it stands.",
      "Count one point for each stone and each empty crossing your colour alone surrounds. Shared space counts for neither side. White gets 6½ extra points for going second. The higher total wins.",
    ],
  },
];

export function Learn({
  practice,
  play,
}: {
  practice: (l: Puzzle) => void;
  play: () => void;
}) {
  const [page, set] = useState(() => Number(localStorage.chapter) || 0);
  const chapter = chapters[page] ?? chapters[0];
  function turn(i: number) {
    set(i);
    localStorage.chapter = String(i);
    window.scrollTo(0, 0);
  }
  const l = chapter.example === undefined ? null : starters[chapter.example];
  return (
    <div className="book">
      <section>
        <h1>Learn Go</h1>
        <div className="contents">
          {chapters.map(({ title }, i) => (
            <button
              key={title}
              aria-current={page === i ? "page" : undefined}
              onClick={() => turn(i)}
            >
              <small>0{i + 1}</small>
              {title}
            </button>
          ))}
        </div>
      </section>
      <section className="chapter" key={page} aria-live="polite">
        <h2>{chapter.title}</h2>
        {l && <Mini pos={l.start} />}
        {chapter.text.map((t) => (
          <p key={t}>{t}</p>
        ))}
        {l && (
          <button className="plain tinted" onClick={() => practice(l)}>
            Try this puzzle <ArrowRight />
          </button>
        )}
        <footer>
          <button disabled={!page} onClick={() => turn(page - 1)}>
            <ChevronLeft />
            Previous
          </button>
          <small>
            {page + 1} / {chapters.length}
          </small>
          {page < chapters.length - 1 ? (
            <button onClick={() => turn(page + 1)}>
              Next
              <ChevronRight />
            </button>
          ) : (
            <button onClick={play}>
              Play Go
              <ArrowRight />
            </button>
          )}
        </footer>
        <LegalLinks />
      </section>
    </div>
  );
}

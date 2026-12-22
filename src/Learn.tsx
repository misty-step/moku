import { rankLabel } from "./RankCheck";
import { LegalLinks } from "./LegalLinks";
import { useState } from "react";
import { ChevronLeft, ChevronRight, ArrowRight } from "lucide-react";
import { useSolved } from "./library";
import { PuzzleTable, type Table } from "./PuzzleTable";
import { diagram, exercises } from "./study";
import type { Position } from "./types";
import { Mini } from "./ui";

const illustrations: Record<number, Position> = {
  // Corner star point: two edges shelter the first stone.
  0: diagram([".........", ".........", "..x......"]),
  // Clean settled board: Black owns the left, White owns the right, neutral center.
  5: diagram([
    "...x.o...",
    "...x.o...",
    "...x.o...",
    "...x.o...",
    "...x.o...",
    "...x.o...",
    "...x.o...",
    "...x.o...",
    "...x.o...",
  ]),
};

const chapters = [
  {
    title: "The first stone",
    example: 3,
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
    example: 4,
    text: [
      "Sometimes a capture leaves the capturing stone with just one liberty. Taking it right back would put the board exactly as it was. This is called ko.",
      "In Moku you can’t recreate any earlier board position. Play elsewhere first. A threat in another corner might persuade your opponent to answer, changing the position so you can take back.",
    ],
  },
  {
    title: "Knowing when to pass",
    text: [
      "When you can’t see a way to gain space or protect a group, you can pass. That ends your turn, not the game. Your opponent can keep playing.",
      "When both players pass in a row, tap trapped groups to mark them dead or resume play. In online friend games, capture them before passing.",
      "Count one point for each stone and each empty crossing your colour alone surrounds. Shared space counts for neither side. White gets 6½ extra points for going second. The higher total wins.",
    ],
  },
];

export function Learn({
  findRank,
  play,
  table,
}: {
  findRank: () => void;
  play: () => void;
  table: Table;
}) {
  const [page, set] = useState(() => Number(localStorage.chapter) || 0);
  const chapter = chapters[page] ?? chapters[0];
  const [practising, practise] = useState(false);
  const { solved, solve } = useSolved();
  function turn(i: number) {
    set(i);
    localStorage.chapter = String(i);
  }
  const l = chapter.example === undefined ? null : exercises[chapter.example];
  const boardPos = illustrations[page] ?? l!.start;
  if (l && practising) {
    const back = { label: "Back to the lesson", act: () => practise(false) };
    return (
      <PuzzleTable
        puzzle={l}
        solved={solved.has(l.id)}
        solve={solve}
        next={back}
        close={back}
        table={table}
      />
    );
  }
  return (
    <div className="book" data-calm="">
      <section className="book-index">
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
        <button className="study-link" onClick={findRank}>
          {rankLabel}
          <ArrowRight />
        </button>
      </section>
      <section className="chapter" aria-live="polite">
        <div className="chapter-top">
          <div className="chapter-head">
            <h2>{chapter.title}</h2>
            <div className="chapter-cta">
              {l && (
                <button className="plain tinted" onClick={() => practise(true)}>
                  Try it on the board <ArrowRight />
                </button>
              )}
            </div>
          </div>
          <div className="chapter-board">
            {l ? (
              <button
                aria-label="Try this position on the board"
                onClick={() => practise(true)}
              >
                <Mini pos={boardPos} finish={table.finish} large />
              </button>
            ) : (
              <Mini pos={boardPos} finish={table.finish} large />
            )}
          </div>
        </div>
        <div className="chapter-body" key={page}>
          {chapter.text.map((t) => (
            <p key={t}>{t}</p>
          ))}
        </div>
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

export type Color = 1 | 2; // black, white
export type Cell = 0 | Color;
export type Size = 9 | 13 | 19;
export interface Position {
  size: Size;
  board: Cell[];
  turn: Color;
  captures: [number, number]; // by black, white
  moves: number[]; // zero-based row major; -1 pass
  hashes: string[]; // positional superko
  passes: number; // consecutive; 2 ends
  handicap?: number; // Black stones set out before play; White then moves first
  komi?: number; // White's compensation; 6.5 when absent
}
/** A turning point the engine found in one of your moves. */
export interface Moment {
  ply: number; // moves played before yours
  best: number; // the engine's move
  loss: number; // points given up
  drop: number; // win chance given up, 0..1
}
/** One KataGo comparison, including checks that did not become key moments. */
export type MoveCheck = [ply: number, played: number, steady: boolean];
export interface Game {
  id: string; // online = code
  mode: "solo" | "local" | "live" | "correspondence";
  pos: Position;
  side?: Color; // the player's colour against Moku; Black when absent
  updated: number; // epoch ms
  started?: number; // epoch ms; absent on games begun before it was kept
  resigned?: Color;
  scoring?: true; // pending agreement; absent on legacy final records
  dead?: number[]; // accepted removal, not a change to the move record
  moments?: Moment[];
  checks?: MoveCheck[];
  online?: {
    me: Color;
    joined: boolean;
    deadline: number | null; // epoch ms
    timeout?: Color;
  };
}
/** A game as it is stored and synced: the move record, not the derived board. */
export type Stored = Omit<Game, "pos"> & {
  pos: { size: Size; moves: number[]; handicap?: number; komi?: number };
};

/** One candidate the engine read: its move, the line it expects and where that leaves Black. */
export interface Line {
  move: number;
  pv: number[];
  winrate: number; // Black's chance, 0..1
  score: number; // Black's lead in points
  visits: number;
}
/** The engine's reading of one position. */
export interface Read {
  winrate: number;
  score: number;
  visits: number;
  lines: Line[];
  ownership?: number[]; // -9..9 per point, positive is Black's
  // The move actually played here. `final` when it was the pass that ended
  // the game: its score is then the real result, not an estimate.
  game?: { move: number; winrate: number; score: number; final?: true };
  // Set when the other side has just passed: Black's final margin if the
  // player to move passes too and the board is counted as it stands.
  pass?: number;
}
/** The engine's judgment of the move just played, against its own choice. */
export interface Verdict {
  preWinrate?: number; // Black’s chance before the move
  ply: number;
  played: number;
  best: Line;
  loss: number; // points given up by the mover
  drop: number; // win chance given up by the mover
  gap: number; // how far the best move stood above the second best, in points
  winrate: number;
  score: number;
}

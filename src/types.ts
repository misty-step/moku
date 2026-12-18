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
}
export interface Game {
  id: string; // online = code
  mode: "solo" | "local" | "live" | "correspondence";
  pos: Position;
  updated: number; // epoch ms
  resigned?: Color;
  online?: {
    me: Color;
    joined: boolean;
    deadline: number | null; // epoch ms
    timeout?: Color;
  };
}

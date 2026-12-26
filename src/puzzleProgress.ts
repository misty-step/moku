import type { PuzzleStart } from "./skills";

export type PuzzleResult = { id: string; solved: boolean; start?: PuzzleStart };
export type PuzzleUpdate = { revision: number; results: PuzzleResult[] };

export const themes: Record<string, string> = {
  "atari-capture": "Atari and capture",
  "ladder-net": "Ladders and nets",
  "life-and-death": "Life and death",
  semeai: "Capturing race",
  tesuji: "Tesuji",
  endgame: "Endgame",
  snapback: "Snapback",
  ko: "Ko",
};

const bankId = /^moku-(9x9|13x13|19x19)-[0-9a-f]{10}$/;
const otherId = /^(learn-[a-z-]{1,40}|game-[\w-]{1,64}-\d{1,3})$/;

export function validStart(s: PuzzleStart) {
  return (
    typeof s?.id === "string" &&
    bankId.test(s.id) &&
    typeof s.theme === "string" &&
    Object.hasOwn(themes, s.theme) &&
    typeof s.first === "boolean"
  );
}

export function validResult(r: PuzzleResult) {
  return (
    typeof r?.id === "string" &&
    (bankId.test(r.id) || otherId.test(r.id)) &&
    typeof r.solved === "boolean" &&
    (r.start === undefined
      ? r.solved
      : validStart(r.start) && r.start.id === r.id)
  );
}

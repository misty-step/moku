// Grades run 30 (30 kyu) down to 1 (1 kyu), then 0 (1 dan) to -8 (9 dan).
export const weakest = 30;
export const strongest = -8;
export const clamp = (grade: number) =>
  Math.min(weakest, Math.max(strongest, grade));
export function rankName(grade: number) {
  return rank(grade, "full");
}
export function shortRank(grade: number) {
  return rank(grade, "short");
}
function rank(grade: number, style: "full" | "short") {
  const g = Math.round(clamp(grade));
  if (style === "short") return g > 0 ? g + "k" : 1 - g + "d";
  return g > 0 ? g + " kyu" : 1 - g + " dan";
}

/** Moku sits one stone above you, which is worth roughly six wins in ten. */
export const opponent = (grade: number) => clamp(grade - 1);

export interface Checkpoint {
  grade: number;
  updated: number;
}

export interface Standing {
  grade: number;
  games: number;
  settled: boolean; // false while the estimate still moves in large steps
}

/** An adaptive staircase over finished games, oldest first. A win climbs by the
 * current step and a loss falls by 0.6 of it, so the estimate comes to rest
 * where you win 3 games in 8 and Moku wins 62.5%. Each change of direction
 * halves the step: fast placement first, then fine adjustment. */
export function standing(
  wins: boolean[],
  grade = 25,
  record?: (before: number, after: number) => void,
): Standing {
  let step = 4;
  let last: boolean | undefined;
  for (const won of wins) {
    if (last !== undefined && last !== won) step = Math.max(0.5, step / 2);
    const before = grade;
    grade = clamp(grade + (won ? -step : 0.6 * step));
    record?.(before, grade);
    last = won;
  }
  return { grade, games: wins.length, settled: step <= 1 };
}

// A mechanical check that a coaching reply invents nothing: every board point
// it names and every score or win chance it quotes must appear in what the
// tools returned. It checks that the figures exist, not that the sentence
// around them is true. Production drops a reply that fails; the eval counts them.

const coordinate = /\b([A-HJ-T])(1[0-9]|[1-9])\b/g;
const words: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

/** Every number under a key that names points or percent, with the ways a
 * person might fairly round it. */
function figures(facts: unknown) {
  const points = new Set<number>();
  const percent = new Set<number>();
  const add = (set: Set<number>, n: number) => {
    const a = Math.abs(n);
    for (const v of [a, Math.round(a), Math.round(a * 2) / 2, Math.floor(a)])
      set.add(Number(v.toFixed(1)));
  };
  const walk = (value: unknown, key = "") => {
    if (typeof value === "number") {
      if (/percent/.test(key)) add(percent, value);
      else if (/points|margin/.test(key)) add(points, value);
    } else if (Array.isArray(value)) value.forEach((v) => walk(v, key));
    else if (value && typeof value === "object")
      for (const [k, v] of Object.entries(value)) walk(v, k);
  };
  walk(facts);
  return { points, percent };
}

const chance =
  /\bwin(?:ning)?[\s-]?(?:chance|rate|percentage)s?\b|\bchances? of winning\b/i;

export interface Grounding {
  ok: boolean;
  /** Board points named that no tool result contains. */
  moves: string[];
  /** Scores or win chances quoted that no tool result contains. */
  numbers: string[];
}

export function grounded(reply: string, facts: unknown[]): Grounding {
  const known = new Set(JSON.stringify(facts).match(coordinate) ?? []);
  const moves = [...new Set(reply.match(coordinate) ?? [])].filter(
    (c) => !known.has(c),
  );
  const { points, percent } = figures(facts);
  const numbers: string[] = [];
  const amount = "(\\d+(?:\\.\\d+)?|" + Object.keys(words).join("|") + ")";
  const value = (s: string) => words[s.toLowerCase()] ?? Number(s);
  for (const m of reply.matchAll(
    new RegExp("\\b" + amount + "(?:\\s+|-)percentage(?:\\s+|-)points?\\b", "gi"),
  ))
    if (!percent.has(value(m[1]))) numbers.push(m[0]);
  for (const m of reply.matchAll(
    new RegExp("\\b" + amount + "(?:\\s*|-)(?:points?|pts?)\\b", "gi"),
  )) {
    // "Win chance fell 24 points" is a percentage, said the way people say it.
    const start = Math.max(0, reply.slice(0, m.index).search(/[^.;!?]*$/));
    const end = m.index + reply.slice(m.index).search(/[.;!?](?:\s|$)|$/);
    const ofChance = chance.test(reply.slice(start, end));
    const n = value(m[1]);
    if (!points.has(n) && !(ofChance && percent.has(n))) numbers.push(m[0]);
  }
  for (const m of reply.matchAll(
    new RegExp("\\b" + amount + "\\s*(?:%|percent\\b)", "gi"),
  ))
    if (!percent.has(value(m[1]))) numbers.push(m[0]);
  return { ok: !moves.length && !numbers.length, moves, numbers };
}

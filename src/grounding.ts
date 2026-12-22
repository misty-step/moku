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
  /** Moves the reply gives to the wrong player. */
  sides?: string[];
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

export type Side = "Black" | "White";
/** One move of a KataGo line. `mine`: the player being coached makes it.
 * `aside`: it belongs to a candidate other than the recommended one. */
export interface Ply {
  move: string;
  color: Side;
  mine: boolean;
  aside?: boolean;
}
/** A line's moves with their colours. Reads "E7 F7" and "Black E7, White F7". */
export function plies(
  line: string,
  first: Side,
  me: Side,
  aside = false,
): Ply[] {
  return (line.match(/\b(?:pass|[A-HJ-T]1?\d)\b/gi) ?? []).map((move, i) => {
    const color = i % 2 ? (first === "Black" ? "White" : "Black") : first;
    return { move: move.toUpperCase(), color, mine: color === me, aside };
  });
}

const verbs =
  "play|try|start|begin|extend|connect|cut|take|capture|push|block|hane|atari|follow|continue|respond|answer|reply|jump|move|place|put|defend|go|choose|consider|aim|protect|turn|descend|add|look|use|claim|save";
/** An order, which is always for the player: "play", "then extend to". */
const order = new RegExp(
  `(?:^|[,;:—–-]|\\b(?:then|and|so|just|simply|next|instead|can|should|could|must|to)\\b)\\s*(?:${verbs})\\b`,
  "i",
);
const people =
  /\b(black|white|you|we|they|opponent|moku|your|their)\b(['’]s)?/gi;
const turnOf =
  /^\s*$|^\s*(?:[\w-]+\s+){0,3}(?:reply|answer|response|move|follow-up|cut|block|push|play|choice|continuation)\b/i;
const belongings =
  /^\s+(?:stones?|groups?|chains?|walls?|corners?|sides?|territory|shape|liberties|position|area)\b/i;
const stopped =
  /\b(?:stop\w*|prevent\w*|before|den(?:y|ies|ying)|without|unless|keep\w*)\s+(?:the\s+)?$/i;

type Who = Side | "me" | "them" | null;
/** Who the words around a point say plays there; null when they don't say. */
function speaker(before: string, after: string): Who | "nobody" {
  let who: Who = null;
  // "F7 is White's best reply, and E6…": that clause was about F7.
  before = before.replace(
    /^\s*(?:is|was|would be|as|for|by|from)\b[^,;]*[,;]/,
    ",",
  );
  let rest = before;
  for (const m of before.matchAll(people)) {
    const name = m[1].toLowerCase();
    const tail = before.slice(m.index + m[0].length);
    const owned = !!m[2] || name === "your" || name === "their";
    if (owned ? !turnOf.test(tail) : belongings.test(tail)) continue;
    if (stopped.test(before.slice(0, m.index))) return "nobody";
    who =
      name === "black"
        ? "Black"
        : name === "white"
          ? "White"
          : /^(?:you|we|your)$/.test(name)
            ? "me"
            : "them";
    rest = tail;
  }
  // "White blocks, then extend to…": the order takes over from White.
  if (who ? /[,;:]|\bthen\b/.test(rest) && order.test(rest) : order.test(rest))
    return "me";
  if (who) return who;
  const said =
    /^[\s,(]*(?:(?:is|was|would be|as|for|by|from)\s+)?(?:the\s+)?(black|white|your|you|their|them|opponent)\b/i.exec(
      after,
    )?.[1];
  return !said
    ? null
    : /^you/i.test(said)
      ? "me"
      : /^[bw]/i.test(said)
        ? /^b/i.test(said)
          ? "Black"
          : "White"
        : "them";
}

/** Points a reply hands to the wrong player. KataGo's lines say who makes
 * each move: a move of the opponent's must be named as theirs, and a move
 * recommended to the player must be one of the player's own. `strict` also
 * refuses an opponent's reply that the shown line doesn't contain. When the
 * words leave the player open and the move is the opponent's, that is a miss:
 * a learner would read it as advice. */
export function wrongSides(
  reply: string,
  lines: Ply[][],
  stones: Set<string>,
  strict = false,
): string[] {
  const wrong = new Set<string>();
  const all = lines.flat();
  for (const sentence of reply.split(/[.;!?](?=\s|$)/)) {
    let from = 0;
    let last: { point: string; who: ReturnType<typeof speaker> } | undefined;
    const named = [...sentence.matchAll(/\b[a-hj-t](?:1[0-9]|[1-9])\b/gi)];
    named.forEach((m, i) => {
      const point = m[0].toUpperCase();
      const before = sentence.slice(from, m.index);
      from = m.index + m[0].length;
      const after = sentence.slice(from, named[i + 1]?.index);
      const plays = all.filter((x) => x.move === point);
      if (stones.has(point) && !plays.length) return;
      let who = speaker(before, after);
      if (!who && last && /^[\s,]*(?:(?:and|or|to|→|->|–|-)\s*)?$/.test(before)) {
        // "E7 F7 E6" recites the line itself; "E7 and F7" shares its player.
        const recited = lines.some((l) =>
          l.some(
            (x, n) => x.move === last!.point && l[n + 1]?.move === point,
          ),
        );
        who = recited && !/and|or/.test(before) ? "nobody" : last.who;
      }
      // "White answers Black's E7 with F7."
      if (!who && /^\s*with\s*$/i.test(before) && last) {
        const said = sentence.slice(0, m.index);
        if (/\b(?:answer|repl|respon|meet)/i.test(said)) who = "nobody";
      }
      last = { point, who };
      if (who === "nobody") return;
      const ok =
        who === "me"
          ? plays.some((x) => x.mine && !x.aside)
          : who === null
            ? !plays.length || plays.some((x) => x.mine)
            : plays.length || strict
              ? plays.some(
                  (x) =>
                    (who === "them" ? !x.mine : x.color === who) &&
                    (x.mine || !strict || !x.aside),
                )
              : true;
      if (!ok) wrong.add(point);
    });
  }
  return [...wrong];
}

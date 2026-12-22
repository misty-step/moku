import type {
  EvalCase,
  ModelSummary,
  EvalComparisonSummary,
  AnswerRecord,
  JudgedPair,
} from "../evals/coach-eval/grading";
import { replay } from "./go";
import { point } from "./kata";

// Clean, zero-dependency Markdown-to-HTML renderer for Moku's evaluation report.
// Uses Moku's warm Manaburn editorial palette and stacks tables cleanly into
// labeled mobile cards below 720px so nothing clips or overflows at 390px or
// 1280px, while CLI/API callers (or ?raw=1) still receive raw Markdown.

const escapeHtml = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function renderInline(raw: string): string {
  const codes: string[] = [];
  let text = escapeHtml(raw).replace(/`([^`]+)`/g, (_m, code: string) => {
    const idx = codes.length;
    codes.push(`<code>${code}</code>`);
    return `\u0000CODE${idx}\u0000`;
  });

  text = text.replace(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+|\/[^)\s]+)\)/g,
    '<a href="$2">$1</a>',
  );
  text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(
    /(^|[\s(])_([^_]+)_([\s.,;:!?)—-]|$)/g,
    "$1<em>$2</em>$3",
  );
  text = text.replace(
    /\u0000CODE(\d+)\u0000/g,
    (_m, i: string) => codes[Number(i)],
  );
  return text;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(line.trim());
}

export function markdownToHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      out.push(
        `<blockquote><p>${renderInline(quoteLines.join(" "))}</p></blockquote>`,
      );
      continue;
    }

    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      isTableSeparator(lines[i + 1])
    ) {
      const headers = splitTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join("")}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map(
          (r) =>
            `<tr>${r
              .map((cell, idx) => {
                const label = escapeHtml(headers[idx] ?? "");
                return `<td data-label="${label}">${renderInline(cell)}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("")}</tbody>`;
      out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*]\s+/.test(lines[i].trim())) {
        items.push(
          `<li>${renderInline(lines[i].trim().replace(/^[-*]\s+/, ""))}</li>`,
        );
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith(">") &&
      !/^[-*]\s+/.test(lines[i].trim()) &&
      !(
        lines[i].trim().startsWith("|") &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      )
    ) {
      para.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p>${renderInline(para.join(" "))}</p>`);
  }

  return out.join("\n");
}

interface ReportData {
  generated_at: string;
  chosen_model: string;
  summary: EvalComparisonSummary;
  cases: EvalCase[];
  answers: AnswerRecord[];
  judged: JudgedPair[];
}

const modelLabel = (model: string) =>
  escapeHtml(
    model === "google/gemini-helium"
      ? "Helium"
      : model === "google/gemini-4-neon"
        ? "Neon"
        : model,
  );
const pct = (n: number) => (n * 100).toFixed(1) + "%";

function compare(models: ModelSummary[], attempts: number) {
  function row(
    label: string,
    value: (m: ModelSummary) => number,
    format: (n: number) => string,
    max = Math.max(...models.map(value)),
  ) {
    return `<div class="metric" role="row"><span role="rowheader">${label}</span>${models
      .map(
        (m) =>
          `<b role="cell">${format(value(m))}<i style="--width:${max ? (100 * value(m)) / max : 0}%"></i></b>`,
      )
      .join("")}</div>`;
  }
  return `<div role="table" aria-label="Coach comparison"><div class="metric labels" role="row"><span role="columnheader">Coach</span>${models.map((m) => `<strong role="columnheader">${modelLabel(m.model)}</strong>`).join("")}</div>
    ${row(`Passed ${attempts === 2 ? "both" : "all"} tries`, (m) => m.endToEndPassPowerK, pct, 1)}
    ${row("Grounded", (m) => m.zeroFabricationRate, pct, 1)}
    ${row(
      "Cost per try",
      (m) => m.meanCostUsd,
      (n) => "$" + n.toFixed(4),
    )}
    ${row(
      "Median wait",
      (m) => m.medianMs,
      (n) => (n / 1000).toFixed(2) + " s",
    )}</div>`;
}

// Use the stones before the move, so the two marks are alternatives, not moves in sequence.
function board(c: EvalCase) {
  const { size, katago: k } = c;
  const n = size - 1;
  const grid = Array.from(
    { length: size },
    (_, i) => `M0 ${i}H${n}M${i} 0V${n}`,
  ).join("");
  const circle = (index: number, style: string) =>
    `<circle cx="${index % size}" cy="${Math.floor(index / size)}" r=".455" ${style}/>`;
  const stones = replay(size, c.moves_before)
    .board.map((color, i) =>
      color
        ? circle(
            i,
            color === 1
              ? 'fill="#201f1d"'
              : 'fill="#fffef6" stroke="#ad9877" stroke-width=".035"',
          )
        : "",
    )
    .join("");
  const best = point(k.candidates[0].move, size);
  return `<svg role="img" aria-label="Move ${k.move_number}: ${k.to_play} played A, KataGo chose B" viewBox="-.72 -.72 ${n + 1.44} ${n + 1.44}">
    <path d="${grid}" fill="none" stroke="#635439" stroke-width=".035"/>${stones}
    ${[c.played, best]
      .map(
        (i, j) =>
          circle(i, `fill="${j ? "#28604c" : "#b83917"}"`) +
          `<text x="${i % size}" y="${Math.floor(i / size) + 0.19}" font-size=".55" text-anchor="middle" fill="white">${j ? "B" : "A"}</text>`,
      )
      .join("")}</svg>`;
}

function transcript(a: AnswerRecord) {
  const reply =
    a.why === "silent"
      ? "Stayed quiet."
      : (a.raw ?? a.text ?? "No reply received.");
  return `<p><small>Try ${a.attempt + 1} · ${(a.ms / 1000).toFixed(2)} s${a.why === "ungrounded" ? " · Withheld: ungrounded" : ""}</small>${escapeHtml(reply)}</p>`;
}

function position(data: ReportData, c: EvalCase) {
  const k = c.katago;
  const models = [data.summary.baselineModel, data.summary.challengerModel];
  const answers = data.answers.filter((a) => a.id === c.id);
  const judge = data.judged.find((j) => j.id === c.id);
  const excluded = data.summary.pedagogy.excludedTransportIds.includes(c.id);
  const verdict = excluded
    ? "Timeout"
    : !judge
      ? "Not judged"
      : judge.winner === "inconclusive"
        ? "Split decision"
        : judge.winner === "tie"
          ? "Tie"
          : modelLabel(judge.winner) + " preferred";
  const replies = models
    .map(
      (m) =>
        `<section><h3>${modelLabel(m)}</h3>${answers
          .filter((a) => a.model === m)
          .map(transcript)
          .join("")}</section>`,
    )
    .join("");
  const expectation = {
    speak: "comment",
    silent: "stay quiet",
    either: "comment or stay quiet",
  }[c.expected_behavior];
  return `<details class="position"><summary>
      <span>${c.size}×${c.size} · Move ${k.move_number}</span>
      <strong>${escapeHtml(k.played.move)} · ${k.played.points_lost} pts lost</strong>
      <span>${verdict}</span>
    </summary>
    <div class="record">
    <p>${k.to_play} played <b>${escapeHtml(k.played.move)}</b>. KataGo chose <b>${escapeHtml(k.candidates[0].move)}</b>. In ${c.voice === "key" ? "Key moments" : "Coach"} mode, Moku should ${expectation}.</p>
    <div class="replies">${replies}</div>
    ${
      excluded
        ? "<p>The first reply timed out. This counts against reliability, not as silence or a loss on clarity.</p>"
        : judge
          ? `<details><summary>How the judge compared the first replies</summary>${judge.looks.map((l) => `<p><small>Reply A: ${modelLabel(l.first)}</small>${escapeHtml(l.reason)}</p>`).join("")}</details>`
          : ""
    }
    <details><summary>KataGo reading · ${k.playouts} playouts</summary>
      <p>Expected sequence: <b>${escapeHtml(k.candidates[0].expected_line)}</b></p>
      <pre tabindex="0" aria-label="Raw KataGo data">${escapeHtml(JSON.stringify(k, null, 2))}</pre>
    </details></div>
  </details>`;
}

function dashboard(data: ReportData) {
  const { summary: s, cases } = data;
  const [base, challenger] = [
    s.models[s.baselineModel],
    s.models[s.challengerModel],
  ];
  const chosen = s.models[data.chosen_model];
  const other = chosen === base ? challenger : base;
  const example = cases.find(
    (c) =>
      c.size === 9 &&
      c.category === "opening" &&
      c.played >= 0 &&
      c.katago.played.points_lost > 1 &&
      c.katago.candidates[0].move !== "pass",
  );
  const reply = data.answers.find(
    (a) => a.id === example?.id && a.model === chosen.model && !a.attempt,
  );
  const p = s.pedagogy;
  const titles = {
    opening: "Opening",
    fighting: "Fighting",
    "life-and-death": "Life and death",
    endgame: "Endgame",
    "beginner-coaching": "Beginner lessons",
    "silence-control": "When to stay quiet",
  };
  return `<div class="spread">
    <section>
      <p class="eyebrow">Open results · ${s.nPositions} positions · <time>${escapeHtml(data.generated_at.slice(0, 10))}</time></p>
      <h1>How Moku’s coach is tested.</h1>
      <p class="lead">We gave two language models the same ${s.nPositions} positions and checked every reply against KataGo. Moku’s coach uses ${modelLabel(chosen.model)}. ${
        chosen.meanCostUsd < other.meanCostUsd &&
        chosen.medianMs < other.medianMs
          ? `${modelLabel(chosen.model)} cost ${Math.round((1 - chosen.meanCostUsd / other.meanCostUsd) * 100)}% less per try than ${modelLabel(other.model)}. The median wait was ${((other.medianMs - chosen.medianMs) / 1000).toFixed(1)} seconds shorter.`
          : `${modelLabel(chosen.model)} passed every try on ${pct(chosen.endToEndPassPowerK)} of positions.`
      }
        ${p.verdict.powered ? "" : "The sample was too small to name a clearer teacher."}</p>
      ${compare([base, challenger], s.attemptsPerPosition)}
      <p class="note">A pass requires a response that matches KataGo’s data and speaks or stays quiet as expected. Grounded means the moves and numbers in a usable reply match the board or the engine’s reading. It doesn’t guarantee a good explanation.</p>
      <details class="method"><summary>What counted in ${s.nPositions} positions?</summary>
        ${[base, challenger].map((m) => `<p><b>${modelLabel(m.model)}</b> · ${m.usableAttempts - m.fabricationVetoedAttempts} of ${m.usableAttempts} usable replies grounded. ${m.transportFailedAttempts} of ${m.attempts} attempts failed to arrive.</p>`).join("")}
        <p>An AI judge compared ${p.evaluatedPositions} pairs in both orders. ${modelLabel(base.model)} won ${p.baselineWins}, ${modelLabel(challenger.model)} won ${p.challengerWins}, ${p.genuineTies} tied and ${p.inconclusiveSplits} changed with order. Human teachers haven’t validated the judge.</p>
      </details>
    </section>
    ${
      example && reply?.text
        ? `<aside>
      <p class="eyebrow">Opening example · Move ${example.katago.move_number}</p>
      ${board(example)}
      <div class="legend"><span>Played ${escapeHtml(example.katago.played.move)}</span><span>KataGo ${escapeHtml(example.katago.candidates[0].move)}</span></div>
      <p class="quote">“${escapeHtml(reply.text)}”</p>
      <small>${modelLabel(chosen.model)} · First reply</small>
    </aside>`
        : ""
    }
  </div>
  <h2>Explore ${s.nPositions} positions</h2>
  <p class="note">Choose a position to compare replies, see the judge’s reasoning and inspect KataGo’s reading.</p>
  ${Object.entries(titles)
    .map(([category, title]) => {
      const group = cases.filter((c) => c.category === category);
      return `<details class="group"><summary>${title}<span>${group.length}</span></summary>${group.map((c) => position(data, c)).join("")}</details>`;
    })
    .join("")}`;
}

export function renderReportPage(
  markdown: string,
  data?: ReportData,
  rawHref = "/docs/coach-eval-report.md?raw=1",
): string {
  const titleMatch = markdown.match(/^#\s+(.+)$/m);
  const title = titleMatch
    ? titleMatch[1].trim()
    : "Moku Go Coach Evaluation Report";
  const body = data
    ? dashboard(data) +
      `<details class="appendix"><summary>Full methods and statistics</summary>${markdownToHtml(markdown.split("## 7. Every Position")[0].replace(/^# .+\n/, ""))}</details>`
    : markdownToHtml(markdown);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <script>try { if (["light","dark"].includes(localStorage.theme)) document.documentElement.style.colorScheme = localStorage.theme; } catch {}</script>
  <title>${escapeHtml(title)} — Moku</title>
  <link rel="icon" type="image/svg+xml" href="/little-board.svg" />
  <style>
    :root {
      color-scheme: light dark;
      --accent: light-dark(#24604d, #96d7b6);
      --warm: var(--mb-accent-text);
      --bg: var(--mb-surface);
      --surface: light-dark(#fffdf7,#22262a);
      --ink: var(--mb-ink);
      --line: light-dark(#d7d1c5,#43464b);
      --muted: var(--mb-muted);
      --surface-alt: light-dark(#efe9dc,#303235);
      --accent-soft: light-dark(#e6efe9,#22322d);
      --serif: "Instrument Serif", Georgia, "Times New Roman", serif;
      --sans: "IBM Plex Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      --shadow: 0 1px 2px rgba(29, 26, 22, 0.05), 0 6px 18px rgba(29, 26, 22, 0.04);
    }
    *, *::before, *::after { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: var(--sans);
      font-size: 16px;
      line-height: 1.62;
      -webkit-font-smoothing: antialiased;
      overflow-wrap: anywhere;
    }
    header {
      border-bottom: 1px solid var(--line);
      background: var(--surface);
    }
    nav {
      max-width: 1120px;
      margin: 0 auto;
      padding: 12px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      font-size: 14px;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: var(--ink);
      text-decoration: none;
      font-size: 22px;
      font-weight: 600;
      letter-spacing: -0.04em;
    }

    .nav-actions {
      display: inline-flex;
      align-items: center;
      gap: 10px;
    }
    .pill-link {
      display: inline-flex;
      align-items: center;
      min-height: 36px;
      padding: 6px 12px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: var(--bg);
      color: var(--ink);
      text-decoration: none;
      font-size: 13px;
      font-weight: 500;
      transition: background 120ms ease, border-color 120ms ease;
    }
    .pill-link:hover {
      background: var(--surface-alt);
      border-color: var(--muted);
    }
    main {
      max-width: 1120px;
      margin: 0 auto;
      padding: 28px 20px 72px;
    }
    h1 {
      font-family: var(--serif);
      font-weight: 400;
      font-size: clamp(2.6rem,6vw,4.7rem);
      line-height: 1.12;
      letter-spacing: -0.045em;
      margin: 0 0 12px;
    }
    h2 {
      font-family: var(--serif);
      font-weight: 400;
      font-size: clamp(1.4rem, 3vw, 1.75rem);
      line-height: 1.22;
      margin: 36px 0 14px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--line);
    }
    h3 {
      font-size: 1.02rem;
      font-weight: 600;
      line-height: 1.35;
      margin: 24px 0 8px;
    }
    p { margin: 0 0 14px; overflow-wrap: anywhere; }
    ul { margin: 0 0 16px; padding-left: 20px; }
    li { margin: 0 0 7px; overflow-wrap: anywhere; }
    a { color: var(--accent); }
    code {
      font-family: var(--mono);
      font-size: 0.84em;
      background: var(--surface-alt);
      border: 1px solid var(--line);
      padding: 1px 6px;
      border-radius: 5px;
      overflow-wrap: anywhere;
    }
    td strong code {
      background: var(--accent-soft);
      border-color: transparent;
      color: var(--ink);
      font-weight: 600;
    }
    blockquote {
      margin: 18px 0 22px;
      padding: 16px 20px;
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 10px;
      box-shadow: var(--shadow);
      font-size: 0.95rem;
    }
    blockquote p:last-child { margin-bottom: 0; }
    .table-wrap {
      width: 100%;
      max-width: 100%;
      overflow-x: auto;
      margin: 14px 0 20px;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: var(--surface);
      box-shadow: var(--shadow);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
      text-align: left;
    }
    th, td {
      padding: 11px 14px;
      border-bottom: 1px solid var(--line);
      vertical-align: top;
    }
    th {
      font-weight: 600;
      font-size: 13px;
      color: var(--muted);
      background: var(--surface-alt);
      line-height: 1.35;
    }
    tr:last-child td { border-bottom: none; }
    @media (max-width: 720px) {
      main { padding: 20px 14px 56px; }
      nav { padding: 10px 14px; }
      .table-wrap {
        border: none;
        background: transparent;
        box-shadow: none;
        overflow-x: visible;
      }
      table, thead, tbody, tr, td { display: block; width: 100%; }
      thead { display: none; }
      tr {
        background: var(--surface);
        border: 1px solid var(--line);
        border-radius: 10px;
        box-shadow: var(--shadow);
        margin-bottom: 12px;
        padding: 8px 12px;
      }
      td {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 7px 0;
        border-bottom: 1px solid var(--line);
        font-size: 14px;
      }
      td:last-child { border-bottom: none; }
      td::before {
        content: attr(data-label);
        font-size: 11.5px;
        font-weight: 600;
        color: var(--muted);
        letter-spacing: 0.01em;
      }
    }
    body { font-variant-numeric: tabular-nums; }
    .spread { display:grid; grid-template-columns: minmax(0,1.55fr) minmax(0,1fr); gap:clamp(24px,6vw,80px); align-items:start; }
    .eyebrow { font-size:.75rem; font-weight:600; color:var(--muted); text-transform:uppercase; letter-spacing:.1em; margin-bottom:8px; }
    time { white-space:nowrap; }
    .lead { font-size:1.15rem; line-height:1.45; margin-bottom:24px; text-wrap:pretty; }
    aside { border:1px solid var(--line); background:var(--surface); padding:24px; border-radius:16px; }
    aside svg { margin:16px auto; display:block; width:min(92%,260px); background:#eac48b; border-radius:6px; font-weight:bold; }
    .legend { display:flex; flex-wrap:wrap; gap:16px; justify-content:center; font-size:.875rem; }
    .legend span::before { content:"A"; display:inline-grid; place-content:center; background:#b83917; color:white; border-radius:50%; width:20px; height:20px; margin-right:4px; font-size:12px; }
    .legend span + span::before { content:"B"; background:#28604c; }
    .quote { margin:24px 0 8px; font:1.4rem/1.3 var(--serif); text-wrap:pretty; }
    .metric { display:grid; grid-template-columns:1.18fr 1fr 1fr; gap:clamp(12px,3vw,40px); align-items:center; border-bottom:1px solid var(--line); padding-block:8px; }
    .metric span, .note, small { color:var(--muted); font-size:.9rem; }
    .note { margin-block:16px 8px; }
    .metric b { font-size:1.25rem; font-weight:500; }
    .metric :nth-child(2) { --bar:var(--accent); }
    .metric :nth-child(3) { --bar:var(--warm); }
    .metric strong { color:var(--bar); }
    .metric i { display:block; margin-top:4px; height:5px; background:linear-gradient(to right,var(--bar) var(--width),var(--line) var(--width)); border-radius:2px; }
    details { border-bottom:1px solid var(--line); }
    summary { display:flex; align-items:center; gap:8px; cursor:pointer; padding:12px 0; min-height:44px; list-style:none; }
    summary::-webkit-details-marker { display:none; }
    summary::after { content:"+"; margin-left:auto; font:22px/1 var(--sans); }
    details[open] > summary::after { content:"−"; }
    summary:hover, details[open] > summary, .method summary { color:var(--accent); }
    .method { border:0; font-size:.9rem; }
    .method summary { font-weight:600; }
    summary:focus-visible, a:focus-visible { outline:2px solid var(--warm); outline-offset:3px; }
    .group > summary { font-weight:600; font-size:1.125rem; }
    .group > summary span { color:var(--muted); font-size:.875rem; font-weight:400; }
    .position { padding:0 16px; background:var(--surface); }
    .position > summary { display:grid; grid-template-columns:1fr 1fr 1fr auto; }
    .position > summary span:last-child { color:var(--muted); font-size:.9rem; }
    .record { padding:8px 0 16px; }
    .replies { display:grid; grid-template-columns:1fr 1fr; gap:24px; }
    .replies h3 { margin-top:0; }
    small { display:block; }
    pre { white-space:pre-wrap; overflow-wrap:anywhere; max-height:24rem; overflow:auto; background:var(--bg); padding:16px; font-size:.8rem; }
    .appendix { margin-top:24px; }
    .appendix > summary { font-weight:600; }
    @media(max-width:820px) {
      .eyebrow { letter-spacing:.04em; font-size:.72rem; text-wrap:balance; }
      .spread, .replies { grid-template-columns:100%; gap:16px; }
      aside { padding:16px; }
      .position > summary { grid-template-columns:1fr 1fr auto; font-size:.875rem; }
      .position > summary::after { grid-area:1/3/3/4; }
      .position > summary span:last-child { grid-column:1/3; }
      .position { padding:0 8px; }
      .metric b { font-size:1.05rem; }
      .metric span { line-height:1.3; }
      .metric { gap:8px; }
      .nav-actions { gap:4px; }
      .pill-link { padding-inline:8px; }
    }
  </style>
</head>
<body>
  <header>
    <nav aria-label="Report navigation">
      <a class="brand" href="/">
        <svg viewBox="0 0 64 64" aria-hidden="true" width="32" height="32"><mask id="lb"><rect width="64" height="64" fill="#fff"/><circle cx="32" cy="32" r="12.7"/></mask><g fill="none" stroke="currentColor" mask="url(#lb)"><rect x="6" y="6" width="52" height="52" rx="10" stroke-width="3.6"/><path d="M6 19H58M19 6V58M6 32H58M32 6V58M6 45H58M45 6V58" stroke-width="2.2"/></g><circle cx="32" cy="32" r="10.5" fill="currentColor"/></svg>
        <span>Moku</span>
      </a>
      <div class="nav-actions">
        <a class="pill-link" href="/">← Play Go</a>
        <a class="pill-link" href="${escapeHtml(rawHref)}">Raw Markdown</a>
      </div>
    </nav>
  </header>
  <main>
    ${body}
  </main>
</body>
</html>`;
}

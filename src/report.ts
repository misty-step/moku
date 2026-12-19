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
  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_m, i: string) => codes[Number(i)]);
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
      out.push(`<blockquote><p>${renderInline(quoteLines.join(" "))}</p></blockquote>`);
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

export function renderReportPage(
  markdown: string,
  rawHref = "/docs/coach-eval-report.md?raw=1",
): string {
  const titleMatch = markdown.match(/^#\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim() : "Moku Go Coach Evaluation Report";
  const body = markdownToHtml(markdown);

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — Moku</title>
  <link rel="icon" type="image/svg+xml" href="/interval.svg" />
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f6f2e8;
      --surface: #fffdf7;
      --surface-alt: #efe9dc;
      --ink: #1d1a16;
      --muted: #5d564b;
      --line: #ddd5c5;
      --accent: #2d5a4c;
      --accent-soft: #e6efe9;
      --serif: "Instrument Serif", Georgia, "Times New Roman", serif;
      --sans: "IBM Plex Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      --mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
      --shadow: 0 1px 2px rgba(29, 26, 22, 0.05), 0 6px 18px rgba(29, 26, 22, 0.04);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #171614;
        --surface: #21201d;
        --surface-alt: #2a2824;
        --ink: #f0ece3;
        --muted: #aba395;
        --line: #35312a;
        --accent: #8cc9b3;
        --accent-soft: #22322d;
        --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 8px 20px rgba(0, 0, 0, 0.22);
      }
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
      overflow-x: hidden;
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
      font-weight: 600;
      letter-spacing: -0.01em;
    }
    .brand img {
      width: 22px;
      height: 22px;
      border-radius: 5px;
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
      font-size: clamp(2rem, 5vw, 2.85rem);
      line-height: 1.12;
      letter-spacing: -0.015em;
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
  </style>
</head>
<body>
  <header>
    <nav aria-label="Report navigation">
      <a class="brand" href="/">
        <img src="/interval.svg" alt="" width="22" height="22" />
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

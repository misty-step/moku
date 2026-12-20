import test from "node:test";
import assert from "node:assert/strict";
import { markdownToHtml, renderReportPage } from "../src/report";

test("markdownToHtml renders tables in scroll wrappers, headings, blockquotes, lists, and escapes HTML", () => {
  const md = `# Report Title

> **Note:** Check \`p = 0.0574\` and [Moku](/).

| Gate | Badge |
| --- | --- |
| Zero-Fab | **\`NON_INFERIOR\`** |

- Item with <script>alert(1)</script> escaped
`;
  const html = markdownToHtml(md);
  assert.match(html, /<h1>Report Title<\/h1>/);
  assert.match(html, /<blockquote><p><strong>Note:<\/strong>/);
  assert.match(html, /<div class="table-wrap"><table><thead><tr><th>Gate<\/th><th>Badge<\/th><\/tr><\/thead>/);
  assert.match(html, /<td data-label="Badge"><strong><code>NON_INFERIOR<\/code><\/strong><\/td>/);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

  const page = renderReportPage(md);
  assert.match(page, /<meta name="viewport" content="width=device-width, initial-scale=1" \/>/);
  assert.match(page, /<a class="pill-link" href="\/">← Play Go<\/a>/);
  assert.match(page, /<a class="pill-link" href="\/docs\/coach-eval-report\.md\?raw=1">Raw Markdown<\/a>/);
  assert.doesNotMatch(page, /border-left:/, "No left-stripe callout cards");
});

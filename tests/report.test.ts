import test from "node:test";
import assert from "node:assert/strict";
import { markdownToHtml, renderReportPage } from "../src/report";
import { reportPage } from "../evals/coach-eval/page";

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
  assert.match(
    html,
    /<div class="table-wrap"><table><thead><tr><th>Gate<\/th><th>Badge<\/th><\/tr><\/thead>/,
  );
  assert.match(
    html,
    /<td data-label="Badge"><strong><code>NON_INFERIOR<\/code><\/strong><\/td>/,
  );
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

  const page = renderReportPage(md);
  assert.match(
    page,
    /<meta name="viewport" content="width=device-width, initial-scale=1" \/>/,
  );
  assert.match(page, /<a class="pill-link" href="\/">← Play Go<\/a>/);
  assert.match(
    page,
    /<a class="pill-link" href="\/docs\/coach-eval-report\.md\?raw=1">Raw Markdown<\/a>/,
  );
  assert.doesNotMatch(page, /border-left:/, "No left-stripe callout cards");
});

test("the built report leads with the measured tradeoff, not claims of better teaching", () => {
  const page = reportPage();
  assert.match(page, /How Moku’s coach is tested/);
  assert.match(page, /Moku’s coach uses Helium/);
  assert.doesNotMatch(page, /Keep Helium/);
  assert.match(page, /62% less per try than Neon/);
  assert.match(page, /too small to name a clearer teacher/);
  assert.match(page, /98\.1%.*90\.4%/);
  assert.match(page, /\$0\.0047.*\$0\.0125/);
  assert.match(page, /2\.58 s.*7\.30 s/);
  assert.match(page, /103 of 103 usable replies grounded/);
  assert.match(page, /104 of 104 usable replies grounded/);
  assert.match(page, /Played F3.*KataGo D4/);
  assert.ok(
    page.indexOf("Moku’s coach uses") < page.indexOf("Full methods and statistics"),
  );
});

test("each position has closed transcripts and a separate engine disclosure; timeout is not silence", () => {
  const page = reportPage();
  assert.equal(page.match(/<details class="position">/g)?.length, 52);
  assert.equal(page.match(/<details><summary>KataGo reading/g)?.length, 52);
  assert.equal(page.match(/<small>Try [12] ·/g)?.length, 208);
  assert.equal(page.match(/No reply received\./g)?.length, 1);
  assert.match(page, /Stayed quiet\./);
  assert.match(page, /D4 E4 D3 D6 C6 D5 C4 E7 C5 F8/);
  assert.match(page, /The first reply timed out/);
  assert.doesNotMatch(page, /"history":|&quot;history&quot;:/);
});

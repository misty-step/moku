// Build the public report offline. No judge calls or game history in the page.
import { readFileSync, writeFileSync } from "node:fs";
import { renderReportPage } from "../../src/report";
import { loadCases } from "./run";

const read = (file: string) =>
  readFileSync(new URL(file, import.meta.url), "utf8");

export function reportPage() {
  const cases = loadCases();
  const receipt = JSON.parse(read("./results/summary.json"));
  if (cases.length !== receipt.summary.nPositions)
    throw new Error(
      "Position bank changed. Rebuild the coach evaluation first.",
    );
  return renderReportPage(read("../../docs/coach-eval-report.md"), {
    ...receipt,
    cases,
    answers: JSON.parse(read("./results/answers.json")),
    judged: JSON.parse(read("./results/judged.json")).judged,
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  // Reuse the studio's fingerprinted Manaburn sheet and local fonts.
  const sheet = readFileSync("dist/index.html", "utf8").match(
    /<link [^>]*href="\/assets\/manaburn-[^"]+\.css"[^>]*>/,
  )?.[0];
  if (!sheet) throw new Error("Missing studio stylesheet");
  writeFileSync(
    "dist/docs/coach-eval-view.html",
    reportPage().replace("<style>", sheet + "<style>"),
  );
}

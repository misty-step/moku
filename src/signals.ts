// Product events and uncaught errors go to this site's own Worker, which
// forwards a fixed vocabulary to PostHog and Sentry. No vendor script runs here.
const visit = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) =>
  n.toString(16).padStart(2, "0"),
).join("");

export function track(
  event: string,
  fields: Record<string, string | number | boolean | undefined> = {},
) {
  try {
    navigator.sendBeacon?.(
      "/api/events",
      // The Worker stamps the project itself; saying it here too keeps the
      // request self-describing to anyone reading the network log.
      JSON.stringify({ event, visit, project: "moku", ...fields }),
    );
  } catch {
    /* Telemetry never interrupts play. */
  }
}

let reported = 0;
function report(error: unknown, line?: number, column?: number) {
  if (reported++ < 5)
    track("error", { type: (error as Error | undefined)?.name, line, column });
}
window.addEventListener("error", (e) => report(e.error, e.lineno, e.colno));
window.addEventListener("unhandledrejection", (e) => report(e.reason));

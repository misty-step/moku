// Only the Worker talks to PostHog and Sentry, and only in a closed vocabulary:
// no request bodies, URLs, keys, game records or free text leave this file.
export interface Signals {
  REVISION: string;
  ENVIRONMENT?: string;
  POSTHOG_KEY?: string;
  POSTHOG_HOST?: string;
  SENTRY_DSN?: string;
}
type Wait = { waitUntil(promise: Promise<unknown>): void };
type Fields = Record<string, string | number | boolean | undefined>;

// What the browser may report, and the fields each event may carry.
const events: Record<string, string[]> = {
  app_opened: ["voice", "board", "room", "stones", "account"],
  game_started: ["mode", "size"],
  game_finished: ["mode", "size", "moves", "won", "rank"],
  review_opened: ["size"],
  moku_asked: ["size", "review"],
  puzzle_solved: ["personal"],
  voice_changed: ["voice"],
  theme_changed: ["board", "room", "stones"],
  devices_synced: ["how"],
  pro_upgrade_clicked: ["where"],
};
const errors = ["TypeError", "RangeError", "ReferenceError", "SyntaxError"];
const plain = (value: unknown) =>
  typeof value === "boolean" ||
  (typeof value === "number" && Number.isFinite(value)) ||
  (typeof value === "string" && /^[\w .-]{0,40}$/.test(value));

/** Send one payload. Resolves to the HTTP status it got, or 0 if unreachable. */
function post(ctx: Wait, url: string | URL, body: string, type: string) {
  const host = new URL(url).hostname;
  const sent = fetch(url, {
    method: "POST",
    headers: { "content-type": type },
    body,
    redirect: "manual",
    signal: AbortSignal.timeout(3000),
  }).then(
    async (response) => {
      // One line per delivery in the Worker's log: where it went and whether
      // it was accepted.
      console.log("signal", host, response.status);
      await response.body?.cancel();
      return response.status;
    },
    () => {
      console.warn("signal", host, "unreachable");
      return 0;
    },
  );
  ctx.waitUntil(sent);
  return sent;
}
/** What became of a signal: the status each destination answered with. */
export type Receipt = { posthog?: number; sentry?: number };

/** Every event is tagged project=moku so it can be told apart in a shared PostHog project. */
export function capture(
  env: Signals,
  ctx: Wait,
  event: string,
  fields: Fields,
  visit = "moku-worker",
): Promise<Receipt> {
  if (!env.POSTHOG_KEY) return Promise.resolve({});
  const host = env.POSTHOG_HOST || "https://us.i.posthog.com";
  if (!URL.canParse(host)) return Promise.resolve({});
  return post(
    ctx,
    new URL("/i/v0/e/", host),
    JSON.stringify({
      api_key: env.POSTHOG_KEY,
      event,
      distinct_id: visit,
      properties: {
        ...fields,
        project: "moku",
        release: env.REVISION,
        environment: env.ENVIRONMENT || "production",
        $process_person_profile: false,
        $geoip_disable: true,
      },
    }),
    "application/json",
  ).then((posthog) => ({ posthog }));
}

/** A browser event, kept only if it is in the vocabulary above. */
export function browserEvent(
  env: Signals,
  ctx: Wait,
  data: unknown,
): Promise<Receipt> {
  const { event, visit, ...rest } = (data ?? {}) as Record<string, unknown>;
  const allowed = typeof event === "string" && events[event];
  if (!allowed) return Promise.resolve({});
  const fields: Fields = { runtime: "browser" };
  for (const name of allowed)
    if (plain(rest[name])) fields[name] = rest[name] as string;
  const id = typeof visit === "string" && /^[a-f0-9]{16}$/.test(visit);
  return capture(env, ctx, event, fields, id ? (visit as string) : undefined);
}

/** Report a failure to Sentry (when SENTRY_DSN is bound) and to PostHog. */
export function failure(
  env: Signals,
  ctx: Wait,
  operation: string,
  error: unknown,
  browser?: { line?: unknown; column?: unknown },
): Promise<Receipt> {
  const name = (error as Error | undefined)?.name ?? "";
  const type = errors.includes(name) ? name : "Error";
  const runtime = browser ? "browser" : "worker";
  const value = "Moku " + runtime + ": " + operation;
  const captured = capture(env, ctx, "$exception", {
    runtime,
    operation,
    $exception_type: type,
    $exception_message: value,
  });
  if (!env.SENTRY_DSN || !URL.canParse(env.SENTRY_DSN)) return captured;
  const dsn = new URL(env.SENTRY_DSN);
  const path = /^(.*)\/(\d+)\/?$/.exec(dsn.pathname);
  if (!path || dsn.protocol !== "https:" || !/^\w+$/.test(dsn.username))
    return captured;
  const url = new URL(path[1] + "/api/" + path[2] + "/envelope/", dsn.origin);
  url.searchParams.set("sentry_key", dsn.username);
  const event_id = crypto.randomUUID().replaceAll("-", "");
  const timestamp = new Date().toISOString();
  const position = (n: unknown) =>
    Number.isInteger(n) && (n as number) > 0 ? (n as number) : undefined;
  const reported = post(
    ctx,
    url,
    [
      { event_id, sent_at: timestamp },
      { type: "event" },
      {
        event_id,
        timestamp,
        platform: "javascript",
        level: "error",
        release: env.REVISION,
        environment: env.ENVIRONMENT || "production",
        tags: { project: "moku", runtime, operation },
        exception: {
          values: [
            {
              type,
              value,
              stacktrace: browser && {
                frames: [
                  {
                    filename: "app.js",
                    lineno: position(browser.line),
                    colno: position(browser.column),
                    in_app: true,
                  },
                ],
              },
            },
          ],
        },
      },
    ]
      .map((part) => JSON.stringify(part))
      .join("\n"),
    "application/x-sentry-envelope",
  );
  return Promise.all([captured, reported]).then(([receipt, sentry]) => ({
    ...receipt,
    sentry,
  }));
}

// Only the Worker talks to PostHog and Sentry, and only in a closed vocabulary:
// no request bodies, URLs, keys, game records or free text leave this file.
import { finishes, rooms, stoneStyles } from "./finishes";

export interface Signals {
  REVISION: string;
  ENVIRONMENT?: string;
  POSTHOG_KEY?: string;
  POSTHOG_HOST?: string;
  SENTRY_DSN?: string;
}
type Wait = { waitUntil(promise: Promise<unknown>): void };
type Fields = Record<string, string | number | boolean | undefined>;

// Allow only values the controls can produce. Even a short, plain string
// in a valid field could otherwise contain a private question.
const oneOf =
  (...choices: unknown[]) =>
  (value: unknown) =>
    choices.includes(value);
const flag = (value: unknown) => typeof value === "boolean";
const size = oneOf(9, 13, 19);
const mode = oneOf("solo", "local", "live", "correspondence");
const voice = oneOf("silent", "quiet", "key", "coach");
const look = {
  board: oneOf(...finishes),
  room: oneOf(...rooms.map((r) => r.id)),
  stones: oneOf(...stoneStyles.map((s) => s.id)),
};
const events: Record<string, Record<string, (value: unknown) => boolean>> = {
  app_opened: { voice, ...look, account: oneOf("guest", "synced") },
  game_started: { mode, size },
  game_finished: {
    mode,
    size,
    won: flag,
    moves: (n) =>
      typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 800,
    rank: (label) =>
      typeof label === "string" &&
      /^(?:([1-9]|[12]\d|30) kyu|[1-9] dan)$/.test(label),
  },
  review_opened: { size },
  moku_asked: { size, review: flag },
  puzzle_solved: { personal: flag },
  voice_changed: { voice },
  theme_changed: look,
  devices_synced: { how: oneOf("passkey", "passkey-new") },
  pro_upgrade_clicked: { where: oneOf("account") },
};
const errors = ["TypeError", "RangeError", "ReferenceError", "SyntaxError"];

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
  if (
    !URL.canParse(host) ||
    !["https:", "http:"].includes(new URL(host).protocol)
  )
    return Promise.resolve({});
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
        service: "moku",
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
  if (typeof event !== "string" || !Object.hasOwn(events, event))
    return Promise.resolve({});
  const fields: Fields = { runtime: "browser" };
  for (const [name, valid] of Object.entries(events[event]))
    if (valid(rest[name])) fields[name] = rest[name] as Fields[string];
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
        tags: { project: "moku", service: "moku", runtime, operation },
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

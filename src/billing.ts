export interface BillingEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_PRICE_ID?: string;
  STRIPE_MASTER_PRICE_ID?: string;
  STRIPE_PORTAL_CONFIG_ID?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Optional API origin override for deterministic tests. */
  STRIPE_API_BASE?: string;
  FREE_COACH_LIMIT?: string;
  MASTER_DAILY_COACH_LIMIT?: string;
  MASTER_MONTHLY_COACH_LIMIT?: string;
  MASTER_MONTHLY_TOKEN_LIMIT?: string;
  PRO_DAILY_COACH_LIMIT?: string;
  PRO_MONTHLY_COACH_LIMIT?: string;
}

export const minuteLimit = 6;
export const PRO_PRICE_USD = 5;
export const DEFAULT_FREE_LIMIT = 3;
export const DEFAULT_PRO_DAILY_LIMIT = 40;
export const DEFAULT_PRO_MONTHLY_LIMIT = 400;

const parsePositiveInt = (raw: string | undefined, fallback: number) => {
  const n = Number(raw);
  return raw !== undefined && Number.isInteger(n) && n >= 0 ? n : fallback;
};

export const freeLimit = (env: BillingEnv) =>
  parsePositiveInt(env.FREE_COACH_LIMIT, DEFAULT_FREE_LIMIT);
export const proDailyLimit = (env: BillingEnv) =>
  parsePositiveInt(env.PRO_DAILY_COACH_LIMIT, DEFAULT_PRO_DAILY_LIMIT);
export const proMonthlyLimit = (env: BillingEnv) =>
  parsePositiveInt(env.PRO_MONTHLY_COACH_LIMIT, DEFAULT_PRO_MONTHLY_LIMIT);

/** Whether live Stripe checkout is configured on this deployment. */
export const billingOn = (env: BillingEnv) =>
  Boolean(
    env.STRIPE_SECRET_KEY &&
    env.STRIPE_PRICE_ID &&
    env.STRIPE_MASTER_PRICE_ID &&
    env.STRIPE_PRICE_ID !== env.STRIPE_MASTER_PRICE_ID &&
    env.STRIPE_PORTAL_CONFIG_ID &&
    env.STRIPE_WEBHOOK_SECRET,
  );

export interface SubscriptionRow {
  plan?: "free" | "pro" | "master";
  account: string;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  status: string;
  current_period_end: number | null;
  cancel_at_period_end: number;
  updated: number;
}

export interface CoachingIdentity {
  account: string | null;
  seat: string;
  ipHash: string | null;
}

type Allowance = { priceUsd: number; daily: number; monthly: number };
export interface CoachingStatus {
  plan: "free" | "pro" | "master";
  plans: Record<"pro" | "master", Allowance>;
  portal: boolean;
  heavyDailyLimit: number;
  heavyMonthlyLimit: number;
  heavyLimit: number;
  heavyUsed: number;
  steppedDown: boolean;
  status: string | null;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: number | null;
  priceUsd: number;
  billingOn: boolean;
  minuteLimit: number;
  freeLimit: number;
  freeUsed: number;
  freeRemaining: number;
  proDailyLimit: number;
  proDailyUsed: number;
  proMonthlyLimit: number;
  proMonthlyUsed: number;
}

export interface CoachingAccess {
  allowed: boolean;
  code?: "paywall" | "fair_use";
  message?: string;
  resetAt?: string;
  status: CoachingStatus;
  requestsLastMinute: number;
  requestsToday: number;
}

const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
const utcMonth = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);
const utcMinute = (now = Date.now()) => Math.floor(now / 60_000);

const nextUtcDayIso = (now = Date.now()) => {
  const d = new Date(now);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1),
  ).toISOString();
};

const nextUtcMonthIso = (now = Date.now()) => {
  const d = new Date(now);
  return new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1),
  ).toISOString();
};

/** Hash a network address so raw IPs are never stored in D1. */
export async function hashIp(ip: string | null): Promise<string | null> {
  const cleaned = ip?.trim();
  if (!cleaned) return null;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode("moku-ip:" + cleaned),
  );
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

// Entitlement may lapse while Stripe is collecting a renewal. A lapsed
// entitlement is NOT permission to create another subscription.
export function needsPortal(sub: SubscriptionRow | null): boolean {
  return !!sub && !["canceled", "incomplete_expired"].includes(sub.status);
}

/** True while a subscription entitles the account to paid coaching. */
export function isActiveSubscription(
  sub: SubscriptionRow | null,
  now = Date.now(),
): boolean {
  if (!sub || sub.plan === "free") return false;
  if (sub.status !== "active" && sub.status !== "trialing") return false;
  if (sub.current_period_end && sub.current_period_end <= now) return false;
  return true;
}

export async function getSubscription(
  db: D1Database,
  account: string | null,
): Promise<SubscriptionRow | null> {
  if (!account) return null;
  return db
    .prepare(
      `SELECT account, stripe_customer_id, stripe_subscription_id, status, plan,
              current_period_end, cancel_at_period_end, updated
       FROM subscriptions WHERE account = ?`,
    )
    .bind(account)
    .first<SubscriptionRow>();
}

export async function upsertSubscription(
  db: D1Database,
  row: Omit<SubscriptionRow, "updated">,
  previous?: number | null,
) {
  const result = await db
    .prepare(
      `INSERT INTO subscriptions (
         account, stripe_customer_id, stripe_subscription_id,
         status, current_period_end, cancel_at_period_end, updated, plan
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
       ON CONFLICT (account) DO UPDATE SET
         stripe_customer_id = COALESCE(?2, subscriptions.stripe_customer_id),
         stripe_subscription_id = COALESCE(?3, subscriptions.stripe_subscription_id),
         status = ?4,
         current_period_end = ?5,
         cancel_at_period_end = ?6,
         updated = MAX(?7, subscriptions.updated + 1), plan = ?8
       WHERE ?9 = -1 OR subscriptions.updated = ?9`,
    )
    .bind(
      row.account,
      row.stripe_customer_id,
      row.stripe_subscription_id,
      row.status,
      row.current_period_end,
      row.cancel_at_period_end ? 1 : 0,
      Date.now(),
      row.plan ?? "pro",
      previous === undefined ? -1 : previous,
    )
    .run();
  return result.meta.changes > 0;
}

// Preserve the final fifth for turning points and questions.
export function mustStepDown(
  tokens: number,
  cap: number,
  today: number,
  month: number,
  limits: Allowance,
) {
  return (
    tokens >= cap ||
    today * 5 >= limits.daily * 4 ||
    month * 5 >= limits.monthly * 4
  );
}

async function readCount(
  db: D1Database,
  subject: string,
  bucket: string,
): Promise<number> {
  const row = await db
    .prepare("SELECT used FROM coach_quota WHERE subject = ? AND bucket = ?")
    .bind(subject, bucket)
    .first<{ used: number }>();
  return row?.used ?? 0;
}

/** The active tier, free replies, both paid plans and the current allowance. */
export async function coachingStatus(
  env: BillingEnv,
  db: D1Database,
  identity: CoachingIdentity,
  now = Date.now(),
): Promise<{
  status: CoachingStatus;
  requestsLastMinute: number;
  requestsToday: number;
}> {
  const sub = await getSubscription(db, identity.account);
  const plan = isActiveSubscription(sub, now) ? (sub?.plan ?? "pro") : "free";
  const pro = plan !== "free";
  const day = utcDay(now);
  const month = utcMonth(now);
  const minBucket = "min:" + utcMinute(now);
  const dayBucket = "day:" + day;
  const monthBucket = "month:" + month;
  const freeMax = freeLimit(env);
  const plans = {
    pro: {
      priceUsd: PRO_PRICE_USD,
      daily: proDailyLimit(env),
      monthly: proMonthlyLimit(env),
    },
    master: {
      priceUsd: 15,
      daily: parsePositiveInt(env.MASTER_DAILY_COACH_LIMIT, 150),
      monthly: parsePositiveInt(env.MASTER_MONTHLY_COACH_LIMIT, 1800),
    },
  };
  const limits = plan === "master" ? plans.master : plans.pro;
  const heavyLimit = parsePositiveInt(
    env.MASTER_MONTHLY_TOKEN_LIMIT,
    2_000_000,
  );

  const actorSubject = identity.account
    ? "acct:" + identity.account
    : identity.ipHash
      ? "ip:" + identity.ipHash
      : "seat:" + identity.seat;

  const [
    seatFree,
    acctFree,
    proDailyUsed,
    proMonthlyUsed,
    requestsLastMinute,
    actorToday,
    ledger,
  ] = await Promise.all([
    readCount(db, "seat:" + identity.seat, "free"),
    identity.account ? readCount(db, "acct:" + identity.account, "free") : 0,
    identity.account ? readCount(db, "acct:" + identity.account, dayBucket) : 0,
    identity.account
      ? readCount(db, "acct:" + identity.account, monthBucket)
      : 0,
    readCount(db, actorSubject, minBucket),
    readCount(db, actorSubject, "trial-day:" + day),
    plan === "master"
      ? db
          .prepare(
            "SELECT every_tokens FROM coach_ledger WHERE account=? AND month=?",
          )
          .bind(identity.account, month)
          .first<{ every_tokens: number }>()
      : null,
  ]);

  const heavyUsed = ledger?.every_tokens ?? 0;
  // A club, school or household can share a network. Network counters pace
  // abuse, but are never the identity of a player or their reply allowance.
  const freeUsed = Math.max(seatFree, acctFree);
  const freeRemaining = Math.max(0, freeMax - freeUsed);

  return {
    status: {
      plan,
      plans,
      portal: needsPortal(sub),
      heavyLimit,
      heavyUsed,
      heavyDailyLimit: Math.ceil(plans.master.daily * 0.8),
      heavyMonthlyLimit: Math.ceil(plans.master.monthly * 0.8),
      steppedDown:
        plan === "master" &&
        mustStepDown(
          heavyUsed,
          heavyLimit,
          proDailyUsed,
          proMonthlyUsed,
          limits,
        ),
      status: sub?.status ?? null,
      cancelAtPeriodEnd: Boolean(sub?.cancel_at_period_end),
      currentPeriodEnd: sub?.current_period_end ?? null,
      priceUsd: limits.priceUsd,
      billingOn: billingOn(env),
      minuteLimit, // COACH_LIMIT in wrangler.jsonc
      freeLimit: freeMax,
      freeUsed,
      freeRemaining,
      proDailyLimit: limits.daily,
      proDailyUsed,
      proMonthlyLimit: limits.monthly,
      proMonthlyUsed,
    },
    requestsLastMinute,
    requestsToday: pro ? proDailyUsed : actorToday,
  };
}

/** Check whether this visitor may run an uncached AI coaching turn right now. */
export async function checkCoachingAccess(
  env: BillingEnv,
  db: D1Database,
  identity: CoachingIdentity,
  now = Date.now(),
): Promise<CoachingAccess> {
  const { status, requestsLastMinute, requestsToday } = await coachingStatus(
    env,
    db,
    identity,
    now,
  );
  if (status.plan !== "free") {
    if (status.proDailyUsed >= status.proDailyLimit) {
      return {
        allowed: false,
        code: "fair_use",
        message: `You’ve reached today’s ${status.proDailyLimit} coaching replies. KataGo’s board read is still unlimited, and your daily allowance resets at midnight UTC.`,
        resetAt: nextUtcDayIso(now),
        status,
        requestsLastMinute,
        requestsToday,
      };
    }
    if (status.proMonthlyUsed >= status.proMonthlyLimit) {
      return {
        allowed: false,
        code: "fair_use",
        message: `You’ve reached this month’s ${status.proMonthlyLimit} coaching replies. KataGo’s board read is still unlimited, and your monthly allowance resets on the 1st.`,
        resetAt: nextUtcMonthIso(now),
        status,
        requestsLastMinute,
        requestsToday,
      };
    }
    return { allowed: true, status, requestsLastMinute, requestsToday };
  }
  if (status.freeRemaining <= 0) {
    return {
      allowed: false,
      code: "paywall",
      message: `You’ve used your ${status.freeLimit} free coaching replies. Playing KataGo, puzzles, Learn, themes, and engine reads stay free forever.`,
      status,
      requestsLastMinute,
      requestsToday,
    };
  }
  return { allowed: true, status, requestsLastMinute, requestsToday };
}

/** Record an attempt in the per-minute pacing bucket so System 1 sees real bursts. */
export async function recordMinuteAttempt(
  db: D1Database,
  identity: CoachingIdentity,
  now = Date.now(),
): Promise<number> {
  const subject = identity.account
    ? "acct:" + identity.account
    : identity.ipHash
      ? "ip:" + identity.ipHash
      : "seat:" + identity.seat;
  const bucket = "min:" + utcMinute(now);
  const row = await db
    .prepare(
      `INSERT INTO coach_quota (subject, bucket, used, updated) VALUES (?1, ?2, 1, ?3)
       ON CONFLICT (subject, bucket) DO UPDATE SET used = used + 1, updated = ?3
       RETURNING used`,
    )
    .bind(subject, bucket, now)
    .first<{ used: number }>();
  return row?.used ?? 1;
}

/** Consume one coaching turn from the visitor's free or paid budget. */
export async function recordCoachingUse(
  db: D1Database,
  identity: CoachingIdentity,
  plan: CoachingStatus["plan"],
  now = Date.now(),
  turn?: Pick<import("./coach").Turn, "text" | "spent">,
  everyMove = false,
) {
  const day = utcDay(now);
  const month = utcMonth(now);
  const bump = (subject: string, bucket: string) =>
    db
      .prepare(
        `INSERT INTO coach_quota (subject, bucket, used, updated) VALUES (?1, ?2, 1, ?3)
         ON CONFLICT (subject, bucket) DO UPDATE SET used = used + 1, updated = ?3`,
      )
      .bind(subject, bucket, now);

  const ops: D1PreparedStatement[] = [];
  if (turn && identity.account) {
    const { prompt_tokens, completion_tokens, cost } = turn.spent;
    ops.push(
      db
        .prepare(
          `INSERT INTO coach_ledger VALUES(?,?,?,?,?,?)
      ON CONFLICT(account,month) DO UPDATE SET
      prompt_tokens=prompt_tokens+excluded.prompt_tokens,
      completion_tokens=completion_tokens+excluded.completion_tokens,
      cost_micros=cost_micros+excluded.cost_micros,
      every_tokens=every_tokens+excluded.every_tokens`,
        )
        .bind(
          identity.account,
          month,
          prompt_tokens,
          completion_tokens,
          Math.round(cost * 1e6),
          everyMove ? prompt_tokens + completion_tokens : 0,
        ),
    );
  }
  // Silence still costs inference, but never consumes a player's reply.
  if (turn && !turn.text) {
    if (ops.length) await db.batch(ops);
    return;
  }
  if (plan !== "free" && identity.account) {
    ops.push(
      bump("acct:" + identity.account, "day:" + day),
      bump("acct:" + identity.account, "month:" + month),
    );
  } else {
    ops.push(bump("seat:" + identity.seat, "free"));
    if (identity.account) ops.push(bump("acct:" + identity.account, "free"));
    const actor = identity.account
      ? "acct:" + identity.account
      : identity.ipHash
        ? "ip:" + identity.ipHash
        : "seat:" + identity.seat;
    ops.push(bump(actor, "trial-day:" + day));
  }
  await db.batch(ops);
}

// ---------------------------------------------------------------------------
// Stripe REST API (form-encoded HTTP + Web Crypto webhook verification)
// ---------------------------------------------------------------------------

const stripeBase = (env: BillingEnv) =>
  (env.STRIPE_API_BASE || "https://api.stripe.com").replace(/\/$/, "");

async function stripeRequest<T>(
  env: BillingEnv,
  method: "GET" | "POST",
  path: string,
  params?: Record<string, string>,
  send: typeof fetch = fetch,
  idempotencyKey?: string,
): Promise<T> {
  if (!env.STRIPE_SECRET_KEY) throw new Error("Stripe is not configured.");
  const headers: Record<string, string> = {
    authorization: "Bearer " + env.STRIPE_SECRET_KEY,
  };
  let body: string | undefined;
  if (method === "POST") {
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = new URLSearchParams(params ?? {}).toString();
  }
  const response = await send(stripeBase(env) + path, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(15_000),
  });
  const payload = (await response.json().catch(() => null)) as
    (T & { error?: { message?: string } }) | null;
  if (!response.ok || !payload) {
    throw new Error(
      payload?.error?.message || `Stripe answered ${response.status}.`,
    );
  }
  return payload;
}

async function createCheckoutSession(
  env: BillingEnv,
  options: {
    account: string;
    email: string | null;
    customerId: string | null;
    plan: "pro" | "master";
    lease: string;
    origin: string;
  },
  send: typeof fetch = fetch,
): Promise<{ id: string; url: string }> {
  if (!billingOn(env)) throw new Error("Billing isn’t available here.");
  const params: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]":
      options.plan === "master"
        ? env.STRIPE_MASTER_PRICE_ID!
        : env.STRIPE_PRICE_ID!,
    "line_items[0][quantity]": "1",
    client_reference_id: options.account,
    "metadata[account_id]": options.account,
    "subscription_data[metadata][account_id]": options.account,
    success_url:
      options.origin + "/?pro=welcome&session_id={CHECKOUT_SESSION_ID}",
    cancel_url: options.origin + "/?pro=canceled",
    allow_promotion_codes: "true",
  };
  if (options.customerId) params.customer = options.customerId;
  else if (options.email) params.customer_email = options.email;

  const session = await stripeRequest<{ id: string; url?: string }>(
    env,
    "POST",
    "/v1/checkout/sessions",
    params,
    send,
    options.lease,
  );
  if (!session.id || !session.url)
    throw new Error("Stripe did not return a checkout link.");
  return { id: session.id, url: session.url };
}

export async function createPortalSession(
  env: BillingEnv,
  options: { customerId: string; origin: string },
  send: typeof fetch = fetch,
): Promise<{ url: string }> {
  if (!env.STRIPE_PORTAL_CONFIG_ID)
    throw new Error("Stripe billing management isn't configured.");
  const portal = await stripeRequest<{ url?: string }>(
    env,
    "POST",
    "/v1/billing_portal/sessions",
    {
      customer: options.customerId,
      configuration: env.STRIPE_PORTAL_CONFIG_ID,
      return_url: options.origin + "/?pro=managed",
    },
    send,
  );
  if (!portal.url) throw new Error("Stripe did not return a billing link.");
  return { url: portal.url };
}

interface StripeSubscription {
  id: string;
  customer?: string | { id: string };
  status: string;
  current_period_end?: number;
  items?: { data: { price?: { id: string }; current_period_end?: number }[] };
  cancel_at_period_end?: boolean;
  metadata?: Record<string, string>;
}

const idOf = (v: string | { id: string } | undefined | null): string | null =>
  typeof v === "string" ? v : v && typeof v.id === "string" ? v.id : null;

// Stripe retries and delivers events out of order. Read the current subscription
// rather than trusting a snapshot, invoice line, or client-selected plan. The
// update guard makes concurrent readers retry instead of racing a newer write.
export async function reconcileSubscription(
  env: BillingEnv,
  db: D1Database,
  account: string,
  subscriptionId: string,
  send: typeof fetch = fetch,
  retry = true,
): Promise<boolean> {
  const before = await getSubscription(db, account);
  const sub = await stripeRequest<StripeSubscription>(
    env,
    "GET",
    `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
    undefined,
    send,
  );
  if (sub.id !== subscriptionId || !sub.status)
    throw new Error("Couldn’t read this subscription.");
  if (sub.metadata?.account_id && sub.metadata.account_id !== account)
    return false;

  // A retired Checkout URL or deletion of a previous subscription must
  // never replace the player's current one.
  const terminal = ["canceled", "incomplete_expired"].includes(sub.status);
  if (
    before?.stripe_subscription_id &&
    before.stripe_subscription_id !== sub.id
  ) {
    if (terminal) return false;
    if (needsPortal(before))
      throw new Error("Subscription change still pending.");
  }
  const item = sub.items?.data[0];
  const price = item?.price?.id;
  const plan =
    terminal || !price
      ? "free"
      : price === env.STRIPE_PRICE_ID
        ? "pro"
        : price === env.STRIPE_MASTER_PRICE_ID
          ? "master"
          : "free";
  const end = item?.current_period_end ?? sub.current_period_end;
  const saved = await upsertSubscription(
    db,
    {
      account,
      plan,
      stripe_customer_id: idOf(sub.customer),
      stripe_subscription_id: sub.id,
      status: sub.status,
      current_period_end: end ? end * 1000 : null,
      cancel_at_period_end: sub.cancel_at_period_end ? 1 : 0,
    },
    before?.updated ?? null,
  );
  if (!saved) {
    if (retry)
      return reconcileSubscription(
        env,
        db,
        account,
        subscriptionId,
        send,
        false,
      );
    throw new Error("Subscription changed. Retry sync.");
  }
  return plan !== "free" && ["active", "trialing"].includes(sub.status);
}

interface Checkout {
  status: "open" | "expired" | "complete";
  url?: string;
  metadata?: Record<string, string>;
  client_reference_id?: string | null;
  subscription?: string | StripeSubscription;
}

function readCheckout(env: BillingEnv, sessionId: string, send: typeof fetch) {
  return stripeRequest<Checkout>(
    env,
    "GET",
    "/v1/checkout/sessions/" + encodeURIComponent(sessionId),
    undefined,
    send,
  );
}

/** Reconcile a completed Checkout session immediately when the player returns. */
export async function confirmCheckoutSession(
  env: BillingEnv,
  db: D1Database,
  account: string,
  sessionId: string,
  send: typeof fetch = fetch,
): Promise<boolean> {
  if (!env.STRIPE_SECRET_KEY || !/^cs_[\w-]+$/.test(sessionId)) return false;
  const session = await readCheckout(env, sessionId, send);
  const owner = session.metadata?.account_id || session.client_reference_id;
  const id = idOf(session.subscription);
  if (owner !== account || session.status !== "complete" || !id) return false;
  return reconcileSubscription(env, db, account, id, send);
}

// Only expose a URL after its session ID has been saved under our lease.
// Concurrent tabs get a conflict, not a second payment link. If the previous
// plan was abandoned, Stripe must confirm expiration before we replace it.
export async function openCheckout(
  env: BillingEnv,
  db: D1Database,
  options: {
    account: string;
    email: string | null;
    origin: string;
    plan: "pro" | "master";
  },
  send: typeof fetch = fetch,
) {
  const { account, origin, plan } = options;
  const lease = crypto.randomUUID();
  const now = Date.now();
  const prior = await db
    .prepare(
      `INSERT INTO checkout_attempts (account, lease, locked_until)
     VALUES (?1, ?2, ?3) ON CONFLICT(account) DO UPDATE SET
     lease = ?2, locked_until = ?3 WHERE locked_until <= ?4
     RETURNING session_id, plan`,
    )
    .bind(account, lease, now + 60_000, now)
    .first<{ session_id: string | null; plan: string | null }>();
  if (!prior) return null;
  try {
    let sub = await getSubscription(db, account);
    if (!needsPortal(sub) && prior.session_id) {
      const session = await readCheckout(env, prior.session_id, send);
      if (session.status === "complete") {
        const id = idOf(session.subscription);
        if (!id) return null;
        await reconcileSubscription(env, db, account, id, send);
        sub = await getSubscription(db, account);
      } else if (session.status === "open") {
        if (plan === prior.plan && session.url) return { url: session.url };
        const closed = await stripeRequest<Checkout>(
          env,
          "POST",
          "/v1/checkout/sessions/" +
            encodeURIComponent(prior.session_id) +
            "/expire",
          {},
          send,
        );
        if (closed.status !== "expired") return null;
      } else if (session.status !== "expired") return null;
    }
    if (needsPortal(sub)) {
      if (!sub?.stripe_customer_id) return null;
      const portal = await createPortalSession(
        env,
        {
          customerId: sub.stripe_customer_id,
          origin,
        },
        send,
      );
      return { ...portal, portal: true };
    }
    const session = await createCheckoutSession(
      env,
      {
        ...options,
        lease,
        customerId: sub?.stripe_customer_id ?? null,
      },
      send,
    );
    const saved = await db
      .prepare(
        "UPDATE checkout_attempts SET session_id = ?, plan = ? WHERE account = ? AND lease = ?",
      )
      .bind(session.id, plan, account, lease)
      .run();
    return saved.meta.changes ? { url: session.url } : null;
  } finally {
    await db
      .prepare(
        "UPDATE checkout_attempts SET locked_until = 0 WHERE account = ? AND lease = ?",
      )
      .bind(account, lease)
      .run();
  }
}

function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Verify Stripe's HMAC-SHA256 webhook signature with 5-minute replay tolerance. */
export async function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | undefined,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!signatureHeader || !secret) return false;
  const parts = signatureHeader.split(",").map((p) => p.trim());
  const tPart = parts.find((p) => p.startsWith("t="));
  const v1Parts = parts
    .filter((p) => p.startsWith("v1="))
    .map((p) => p.slice(3));
  if (!tPart || !v1Parts.length) return false;
  const timestamp = Number(tPart.slice(2));
  if (!Number.isFinite(timestamp) || Math.abs(nowSec - timestamp) > 300)
    return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(`${timestamp}.${rawBody}`),
  );
  const expected = Array.from(new Uint8Array(sig), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  return v1Parts.some((candidate) => timingSafeEqualHex(candidate, expected));
}

async function resolveAccount(
  db: D1Database,
  metadataAccount: string | null | undefined,
  subscriptionId: string,
): Promise<string | null> {
  if (metadataAccount) return metadataAccount;
  const row = await db
    .prepare(
      "SELECT account FROM subscriptions WHERE stripe_subscription_id = ?",
    )
    .bind(subscriptionId)
    .first<{ account: string }>();
  return row?.account ?? null;
}

/** Process a verified Stripe webhook event and sync subscription state into D1. */
export async function handleStripeWebhook(
  env: BillingEnv,
  db: D1Database,
  rawBody: string,
  signatureHeader: string | null,
  send: typeof fetch = fetch,
  nowSec = Math.floor(Date.now() / 1000),
): Promise<{ ok: boolean; status: number; event?: string }> {
  if (!env.STRIPE_WEBHOOK_SECRET) return { ok: false, status: 503 };
  const valid = await verifyStripeSignature(
    rawBody,
    signatureHeader,
    env.STRIPE_WEBHOOK_SECRET,
    nowSec,
  );
  if (!valid) return { ok: false, status: 400 };
  let event: { type?: string; data?: { object?: Record<string, unknown> } };
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400 };
  }
  const type = event.type ?? "";
  const obj = event.data?.object ?? {};

  if (
    [
      "checkout.session.completed",
      "customer.subscription.created",
      "customer.subscription.updated",
      "customer.subscription.deleted",
      "invoice.payment_failed",
      "invoice.paid",
    ].includes(type)
  ) {
    const meta = obj.metadata as Record<string, string> | undefined;
    const parent = obj.parent as
      { subscription_details?: { subscription?: string } } | undefined;
    const subId = type.startsWith("customer.subscription.")
      ? String(obj.id ?? "")
      : (idOf(obj.subscription as string | undefined) ??
        parent?.subscription_details?.subscription);
    if (subId) {
      const account = await resolveAccount(
        db,
        type.startsWith("invoice.")
          ? null
          : meta?.account_id || (obj.client_reference_id as string | undefined),
        subId,
      );
      if (account) await reconcileSubscription(env, db, account, subId, send);
    }
  }
  return { ok: true, status: 200, event: type };
}

// Hold both identities from the final allowance check through usage recording.
// D1 batches are atomic. A crashed Worker must not strand a player, and an
// expired request must never release its successor's claim.
export async function claimTurn(
  db: D1Database,
  identity: CoachingIdentity,
  now = Date.now(),
) {
  const id = crypto.randomUUID();
  const [, claim] = await db.batch([
    db.prepare("DELETE FROM coaching_turns WHERE expires <= ?").bind(now),
    db
      .prepare("INSERT OR IGNORE INTO coaching_turns VALUES (?, ?, ?, ?)")
      .bind(id, identity.seat, identity.account, now + 600_000),
  ]);
  if (!claim.meta.changes) return null;
  return () =>
    db.prepare("DELETE FROM coaching_turns WHERE id = ?").bind(id).run();
}

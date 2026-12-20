// Moku Pro Stripe subscriptions ($5/month, 1-click cancel) and per-subject
// coaching quota enforcement (3 free Ask Moku coaching replies strictly fenced
// per IP, browser seat, and account; generous Pro daily & monthly fair-use caps).

export interface BillingEnv {
  STRIPE_SECRET_KEY?: string;
  STRIPE_PRICE_ID?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  /** Optional API origin override for deterministic tests. */
  STRIPE_API_BASE?: string;
  FREE_COACH_LIMIT?: string;
  PRO_DAILY_COACH_LIMIT?: string;
  PRO_MONTHLY_COACH_LIMIT?: string;
}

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
  Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_ID);

export interface SubscriptionRow {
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

export interface CoachingStatus {
  plan: "free" | "pro";
  status: string | null;
  cancelAtPeriodEnd: boolean;
  currentPeriodEnd: number | null;
  priceUsd: number;
  billingOn: boolean;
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

/** True while a subscription entitles the account to Moku Pro coaching. */
export function isActiveSubscription(
  sub: SubscriptionRow | null,
  now = Date.now(),
): boolean {
  if (!sub) return false;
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
      `SELECT account, stripe_customer_id, stripe_subscription_id, status,
              current_period_end, cancel_at_period_end, updated
       FROM subscriptions WHERE account = ?`,
    )
    .bind(account)
    .first<SubscriptionRow>();
}

export async function upsertSubscription(
  db: D1Database,
  row: Omit<SubscriptionRow, "updated">,
) {
  await db
    .prepare(
      `INSERT INTO subscriptions (
         account, stripe_customer_id, stripe_subscription_id,
         status, current_period_end, cancel_at_period_end, updated
       ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
       ON CONFLICT (account) DO UPDATE SET
         stripe_customer_id = COALESCE(?2, subscriptions.stripe_customer_id),
         stripe_subscription_id = COALESCE(?3, subscriptions.stripe_subscription_id),
         status = ?4,
         current_period_end = COALESCE(?5, subscriptions.current_period_end),
         cancel_at_period_end = ?6,
         updated = ?7`,
    )
    .bind(
      row.account,
      row.stripe_customer_id,
      row.stripe_subscription_id,
      row.status,
      row.current_period_end,
      row.cancel_at_period_end ? 1 : 0,
      Date.now(),
    )
    .run();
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

/** Snapshot of this visitor's coaching tier, remaining free taste, and Pro fair-use usage. */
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
  const pro = isActiveSubscription(sub, now);
  const day = utcDay(now);
  const month = utcMonth(now);
  const minBucket = "min:" + utcMinute(now);
  const dayBucket = "day:" + day;
  const monthBucket = "month:" + month;
  const freeMax = freeLimit(env);
  const proDayMax = proDailyLimit(env);
  const proMonthMax = proMonthlyLimit(env);

  const actorSubject = identity.account
    ? "acct:" + identity.account
    : identity.ipHash
      ? "ip:" + identity.ipHash
      : "seat:" + identity.seat;

  const [
    seatFree,
    acctFree,
    ipFree,
    proDailyUsed,
    proMonthlyUsed,
    requestsLastMinute,
    actorToday,
  ] = await Promise.all([
    readCount(db, "seat:" + identity.seat, "free"),
    identity.account ? readCount(db, "acct:" + identity.account, "free") : 0,
    identity.ipHash
      ? readCount(db, "ip:" + identity.ipHash, "free:" + month)
      : 0,
    identity.account ? readCount(db, "acct:" + identity.account, dayBucket) : 0,
    identity.account
      ? readCount(db, "acct:" + identity.account, monthBucket)
      : 0,
    readCount(db, actorSubject, minBucket),
    readCount(db, actorSubject, dayBucket),
  ]);

  const freeUsed = Math.max(seatFree, acctFree, ipFree);
  const freeRemaining = Math.max(0, freeMax - freeUsed);

  return {
    status: {
      plan: pro ? "pro" : "free",
      status: sub?.status ?? null,
      cancelAtPeriodEnd: Boolean(sub?.cancel_at_period_end),
      currentPeriodEnd: sub?.current_period_end ?? null,
      priceUsd: PRO_PRICE_USD,
      billingOn: billingOn(env),
      freeLimit: freeMax,
      freeUsed,
      freeRemaining,
      proDailyLimit: proDayMax,
      proDailyUsed,
      proMonthlyLimit: proMonthMax,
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
  if (status.plan === "pro") {
    if (status.proDailyUsed >= status.proDailyLimit) {
      return {
        allowed: false,
        code: "fair_use",
        message: `You’ve reached today’s ${status.proDailyLimit} Pro coaching replies. KataGo’s board read is still unlimited, and your daily allowance resets at midnight UTC.`,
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
        message: `You’ve reached this month’s ${status.proMonthlyLimit} Pro coaching replies. KataGo’s board read is still unlimited, and your monthly allowance resets on the 1st.`,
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
      message: `You’ve used your ${status.freeLimit} free coaching replies. Playing KataGo, puzzles, Learn, themes, and engine reads stay free forever — upgrade to Moku Pro ($${PRO_PRICE_USD}/month, cancel in one click) for ongoing AI coaching.`,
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

/** Consume one coaching turn from the visitor's free taste or Pro fair-use budget. */
export async function recordCoachingUse(
  db: D1Database,
  identity: CoachingIdentity,
  plan: "free" | "pro",
  now = Date.now(),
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
  if (plan === "pro" && identity.account) {
    ops.push(
      bump("acct:" + identity.account, "day:" + day),
      bump("acct:" + identity.account, "month:" + month),
    );
  } else {
    ops.push(bump("seat:" + identity.seat, "free"));
    if (identity.account) ops.push(bump("acct:" + identity.account, "free"));
    if (identity.ipHash)
      ops.push(bump("ip:" + identity.ipHash, "free:" + month));
    const actor = identity.account
      ? "acct:" + identity.account
      : identity.ipHash
        ? "ip:" + identity.ipHash
        : "seat:" + identity.seat;
    ops.push(bump(actor, "day:" + day));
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
): Promise<T> {
  if (!env.STRIPE_SECRET_KEY) throw new Error("Stripe is not configured.");
  const headers: Record<string, string> = {
    authorization: "Bearer " + env.STRIPE_SECRET_KEY,
  };
  let body: string | undefined;
  if (method === "POST") {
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
    | (T & { error?: { message?: string } })
    | null;
  if (!response.ok || !payload) {
    throw new Error(
      payload?.error?.message || `Stripe answered ${response.status}.`,
    );
  }
  return payload;
}

export async function createCheckoutSession(
  env: BillingEnv,
  options: {
    account: string;
    email: string | null;
    customerId: string | null;
    origin: string;
  },
  send: typeof fetch = fetch,
): Promise<{ id: string; url: string }> {
  if (!billingOn(env))
    throw new Error("Moku Pro billing isn’t active on this copy yet.");
  const params: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]": env.STRIPE_PRICE_ID!,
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
  );
  if (!session.url) throw new Error("Stripe did not return a checkout link.");
  return { id: session.id, url: session.url };
}

export async function createPortalSession(
  env: BillingEnv,
  options: { customerId: string; origin: string },
  send: typeof fetch = fetch,
): Promise<{ url: string }> {
  const portal = await stripeRequest<{ url?: string }>(
    env,
    "POST",
    "/v1/billing_portal/sessions",
    {
      customer: options.customerId,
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
  cancel_at_period_end?: boolean;
  metadata?: Record<string, string>;
}

const idOf = (v: string | { id: string } | undefined | null): string | null =>
  typeof v === "string" ? v : v && typeof v.id === "string" ? v.id : null;

export async function setSubscriptionCancellation(
  env: BillingEnv,
  db: D1Database,
  account: string,
  subscriptionId: string,
  cancelAtPeriodEnd: boolean,
  send: typeof fetch = fetch,
) {
  const sub = await stripeRequest<StripeSubscription>(
    env,
    "POST",
    `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`,
    { cancel_at_period_end: cancelAtPeriodEnd ? "true" : "false" },
    send,
  );
  await upsertSubscription(db, {
    account,
    stripe_customer_id: idOf(sub.customer),
    stripe_subscription_id: sub.id,
    status: sub.status,
    current_period_end: sub.current_period_end
      ? sub.current_period_end * 1000
      : null,
    cancel_at_period_end: sub.cancel_at_period_end ? 1 : 0,
  });
  return sub;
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
  const session = await stripeRequest<{
    id: string;
    status?: string;
    payment_status?: string;
    client_reference_id?: string | null;
    metadata?: Record<string, string>;
    customer?: string | { id: string };
    subscription?: string | StripeSubscription;
  }>(
    env,
    "GET",
    `/v1/checkout/sessions/${encodeURIComponent(sessionId)}?expand[]=subscription`,
    undefined,
    send,
  );
  const owner = session.metadata?.account_id || session.client_reference_id;
  if (owner !== account) return false;
  const paid =
    session.status === "complete" ||
    session.payment_status === "paid" ||
    session.payment_status === "no_payment_required";
  if (!paid) return false;

  const subObj =
    session.subscription && typeof session.subscription === "object"
      ? session.subscription
      : null;
  await upsertSubscription(db, {
    account,
    stripe_customer_id: idOf(session.customer),
    stripe_subscription_id: subObj?.id ?? idOf(session.subscription),
    status: subObj?.status ?? "active",
    current_period_end: subObj?.current_period_end
      ? subObj.current_period_end * 1000
      : null,
    cancel_at_period_end: subObj?.cancel_at_period_end ? 1 : 0,
  });
  return true;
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
  metadataAccount?: string | null,
  subscriptionId?: string | null,
  customerId?: string | null,
): Promise<string | null> {
  if (metadataAccount) return metadataAccount;
  if (subscriptionId) {
    const bySub = await db
      .prepare(
        "SELECT account FROM subscriptions WHERE stripe_subscription_id = ?",
      )
      .bind(subscriptionId)
      .first<{ account: string }>();
    if (bySub) return bySub.account;
  }
  if (customerId) {
    const byCust = await db
      .prepare("SELECT account FROM subscriptions WHERE stripe_customer_id = ?")
      .bind(customerId)
      .first<{ account: string }>();
    if (byCust) return byCust.account;
  }
  return null;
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

  if (type === "checkout.session.completed") {
    const meta = (obj.metadata ?? {}) as Record<string, string>;
    const account = await resolveAccount(
      db,
      meta.account_id || (obj.client_reference_id as string | undefined),
      idOf(obj.subscription as string | { id: string } | undefined),
      idOf(obj.customer as string | { id: string } | undefined),
    );
    if (account) {
      const subId = idOf(
        obj.subscription as string | { id: string } | undefined,
      );
      let subDetails: StripeSubscription | null = null;
      if (subId && env.STRIPE_SECRET_KEY) {
        subDetails = await stripeRequest<StripeSubscription>(
          env,
          "GET",
          `/v1/subscriptions/${encodeURIComponent(subId)}`,
          undefined,
          send,
        ).catch(() => null);
      }
      await upsertSubscription(db, {
        account,
        stripe_customer_id:
          idOf(subDetails?.customer) ??
          idOf(obj.customer as string | { id: string } | undefined),
        stripe_subscription_id: subDetails?.id ?? subId,
        status: subDetails?.status ?? "active",
        current_period_end: subDetails?.current_period_end
          ? subDetails.current_period_end * 1000
          : null,
        cancel_at_period_end: subDetails?.cancel_at_period_end ? 1 : 0,
      });
    }
  } else if (
    type === "customer.subscription.created" ||
    type === "customer.subscription.updated" ||
    type === "customer.subscription.deleted"
  ) {
    const sub = obj as unknown as StripeSubscription;
    const customerId = idOf(sub.customer);
    const account = await resolveAccount(
      db,
      sub.metadata?.account_id,
      sub.id,
      customerId,
    );
    if (account) {
      await upsertSubscription(db, {
        account,
        stripe_customer_id: customerId,
        stripe_subscription_id: sub.id,
        status:
          type === "customer.subscription.deleted"
            ? "canceled"
            : sub.status || "active",
        current_period_end: sub.current_period_end
          ? sub.current_period_end * 1000
          : null,
        cancel_at_period_end: sub.cancel_at_period_end ? 1 : 0,
      });
    }
  } else if (type === "invoice.payment_failed") {
    const customerId = idOf(
      obj.customer as string | { id: string } | undefined,
    );
    const subId = idOf(obj.subscription as string | { id: string } | undefined);
    const account = await resolveAccount(db, null, subId, customerId);
    if (account) {
      await db
        .prepare(
          "UPDATE subscriptions SET status = 'past_due', updated = ? WHERE account = ?",
        )
        .bind(Date.now(), account)
        .run();
    }
  }
  return { ok: true, status: 200, event: type };
}

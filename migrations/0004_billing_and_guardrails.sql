-- Moku Pro subscriptions, per-subject coaching quotas (free taste and Pro
-- daily/monthly fair-use caps), and System 1 guardrail accounting.
CREATE TABLE subscriptions (
  account TEXT PRIMARY KEY,
  stripe_customer_id TEXT UNIQUE,
  stripe_subscription_id TEXT UNIQUE,
  status TEXT NOT NULL,
  current_period_end INTEGER,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL
);
CREATE INDEX subscriptions_customer ON subscriptions (stripe_customer_id);

CREATE TABLE coach_quota (
  subject TEXT NOT NULL,
  bucket TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0,
  updated INTEGER NOT NULL,
  PRIMARY KEY (subject, bucket)
);
CREATE INDEX coach_quota_updated ON coach_quota (updated);

ALTER TABLE coach_usage ADD COLUMN guard_checks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE coach_usage ADD COLUMN guard_blocked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE coach_usage ADD COLUMN guard_cost_micros INTEGER NOT NULL DEFAULT 0;

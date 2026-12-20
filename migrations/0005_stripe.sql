-- Existing subscriptions are the original Pro product.
ALTER TABLE subscriptions ADD COLUMN plan TEXT NOT NULL DEFAULT 'pro'
  CHECK(plan IN ('free', 'pro', 'master'));
UPDATE subscriptions SET plan = 'free' WHERE status IN ('canceled', 'incomplete_expired');

-- Remember the one payable link issued to an account, not its secret URL.
CREATE TABLE checkout_attempts (
  account TEXT PRIMARY KEY,
  session_id TEXT,
  plan TEXT,
  lease TEXT NOT NULL,
  locked_until INTEGER NOT NULL
);

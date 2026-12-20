-- Account totals never contain prompts or board history.
CREATE TABLE coach_ledger (
  account TEXT NOT NULL,
  month TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL,
  completion_tokens INTEGER NOT NULL,
  cost_micros INTEGER NOT NULL,
  every_tokens INTEGER NOT NULL,
  PRIMARY KEY (account, month)
);

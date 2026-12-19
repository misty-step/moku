-- The optional translator: what it has said (so the same lesson is never paid
-- for twice) and how much it has been used each day (so use can be capped and seen).
CREATE TABLE glosses (
  key TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE coach_usage (
  day TEXT PRIMARY KEY,
  calls INTEGER NOT NULL DEFAULT 0,
  cached INTEGER NOT NULL DEFAULT 0,
  refused INTEGER NOT NULL DEFAULT 0,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  cost_micros INTEGER NOT NULL DEFAULT 0
);

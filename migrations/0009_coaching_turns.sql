-- An uncached turn must own both its browser and (if signed in) account.
-- SQLite permits unrelated guests to share a NULL account.
CREATE TABLE coaching_turns (
  id TEXT PRIMARY KEY,
  seat TEXT NOT NULL UNIQUE,
  account TEXT UNIQUE,
  expires INTEGER NOT NULL
);

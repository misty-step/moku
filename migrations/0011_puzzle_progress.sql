-- A hint or a wrong answer can precede the solve on another device.
-- Older solves and lessons may never have a recorded first try.
CREATE TABLE puzzle_progress (
  account TEXT NOT NULL,
  id TEXT NOT NULL,
  solved INTEGER NOT NULL,
  theme TEXT,
  first_try INTEGER,
  revision INTEGER NOT NULL,
  PRIMARY KEY (account, id)
);
CREATE INDEX puzzles_changed ON puzzle_progress (account, revision);

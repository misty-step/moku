-- A checkpoint, not a fictional ranked game. Later results refine this grade.
CREATE TABLE placement (
  account TEXT PRIMARY KEY,
  grade INTEGER NOT NULL CHECK (grade BETWEEN 0 AND 25),
  updated INTEGER NOT NULL
);

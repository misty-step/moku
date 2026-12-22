-- Strong players can state their rank: grades now run to 9 dan (-8) and 30 kyu.
CREATE TABLE placement_next (
  account TEXT PRIMARY KEY,
  grade INTEGER NOT NULL CHECK (grade BETWEEN -8 AND 30),
  updated INTEGER NOT NULL
);
INSERT INTO placement_next SELECT account, grade, updated FROM placement;
DROP TABLE placement;
ALTER TABLE placement_next RENAME TO placement;

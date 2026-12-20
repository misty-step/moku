-- Keep the compact study record on the same row as its SGF move list, so
-- the two are always replaced together. NULL means not yet summarized.
ALTER TABLE games ADD COLUMN habits TEXT;

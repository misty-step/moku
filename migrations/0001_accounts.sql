-- One account gathers the devices a player has linked and the games they share.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  created INTEGER NOT NULL,
  clerk_user TEXT UNIQUE
);
CREATE TABLE devices (
  seat TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts (id),
  joined INTEGER NOT NULL
);
CREATE INDEX devices_account ON devices (account);
CREATE TABLE games (
  account TEXT NOT NULL REFERENCES accounts (id),
  id TEXT NOT NULL,
  updated INTEGER NOT NULL,
  record TEXT NOT NULL,
  PRIMARY KEY (account, id)
);
CREATE INDEX games_updated ON games (account, updated);
CREATE TABLE links (
  code TEXT PRIMARY KEY,
  account TEXT NOT NULL REFERENCES accounts (id),
  expires INTEGER NOT NULL
);

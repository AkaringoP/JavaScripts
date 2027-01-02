-- The groups of every post with their history, and what the limits count.

CREATE TABLE versions (                 -- append-only; one row per change
  id         INTEGER PRIMARY KEY,
  post_id    INTEGER NOT NULL,
  version    INTEGER,                   -- 1, 2, 3 on each post; the highest is what the post has. NULL: an upload that is kept and not shown
  user_id    INTEGER NOT NULL,          -- who did it; for a revert, the admin
  cause      TEXT    NOT NULL CHECK (cause IN ('save', 'upload', 'revert')),
  groups     TEXT    NOT NULL,          -- all groups after the change, as JSON: {"name": ["tag"]}
  created_at INTEGER NOT NULL           -- unix seconds
);
CREATE UNIQUE INDEX versions_post ON versions (post_id, version);
CREATE INDEX versions_user ON versions (user_id, cause, created_at);

CREATE TABLE usage (                    -- one row per user and day; user 0: everyone together
  user_id    INTEGER NOT NULL,
  day        INTEGER NOT NULL,          -- unix seconds / 86400
  minute     INTEGER NOT NULL,          -- unix seconds / 60 of the last request
  per_minute INTEGER NOT NULL,          -- write requests in that minute
  requests   INTEGER NOT NULL,          -- write requests, refused ones included
  uploads    INTEGER NOT NULL,          -- posts uploaded
  PRIMARY KEY (user_id, day)
) WITHOUT ROWID;

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- Plain INTEGER PRIMARY KEY in place of AUTOINCREMENT on the two tables that
-- only grow: AUTOINCREMENT writes one more row per insert. Ids keep rising.
-- Drops the per-user index of auth_events (nothing counts by user any more)
-- and adds request_counts. See TASK.md, section 11 (F1, F5, F25).

CREATE TABLE events_new (
  id              INTEGER PRIMARY KEY,
  post_id         INTEGER NOT NULL,
  tag             TEXT    NOT NULL,
  slot            TEXT    NOT NULL CHECK (slot IN ('uploader', 'community')),  -- after an add or move, before a remove
  action          TEXT    NOT NULL CHECK (action IN ('add', 'remove', 'move')),
  cause           TEXT    NOT NULL CHECK (cause IN ('user', 'undo', 'prune', 'admin', 'revert')),
  user_id         INTEGER NOT NULL,     -- actor; for a prune, whose add caused it
  mark_user_id    INTEGER NOT NULL,     -- owner of the mark; for a move, its owner before
  mark_created_at INTEGER NOT NULL,     -- the mark's own time, so a removal can be undone exactly
  created_at      INTEGER NOT NULL
);
INSERT INTO events_new SELECT * FROM events;
DROP TABLE events;
ALTER TABLE events_new RENAME TO events;
CREATE INDEX events_post ON events (post_id, id);
CREATE INDEX events_user ON events (user_id, created_at);

CREATE TABLE auth_events_new (          -- one row per verify attempt; kept 30 days
  id         INTEGER PRIMARY KEY,
  user_id    INTEGER NOT NULL,
  outcome    TEXT    NOT NULL,          -- 'pending' while Danbooru is asked
  ip_hash    TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
INSERT INTO auth_events_new SELECT * FROM auth_events;
DROP TABLE auth_events;
ALTER TABLE auth_events_new RENAME TO auth_events;
CREATE INDEX auth_events_ip ON auth_events (ip_hash, created_at);

CREATE TABLE request_counts (           -- write requests per user and minute
  user_id INTEGER NOT NULL,
  minute  INTEGER NOT NULL,             -- unix seconds / 60
  n       INTEGER NOT NULL,
  PRIMARY KEY (user_id, minute)
) WITHOUT ROWID;

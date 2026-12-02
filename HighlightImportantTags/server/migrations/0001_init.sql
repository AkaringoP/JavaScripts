-- Marks, their history, blocks, verification attempts and settings.
-- See HighlightImportantTags/TASK.md, section 5.

CREATE TABLE important_tags (
  post_id    INTEGER NOT NULL,
  tag        TEXT    NOT NULL,
  slot       TEXT    NOT NULL CHECK (slot IN ('uploader', 'community')),
  user_id    INTEGER NOT NULL,          -- who owns the mark
  created_at INTEGER NOT NULL,          -- unix seconds
  PRIMARY KEY (post_id, tag)
) WITHOUT ROWID;

CREATE TABLE events (                   -- append-only history
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id         INTEGER NOT NULL,
  tag             TEXT    NOT NULL,
  slot            TEXT    NOT NULL CHECK (slot IN ('uploader', 'community')),  -- after an add or move, before a remove
  action          TEXT    NOT NULL CHECK (action IN ('add', 'remove', 'move')),
  cause           TEXT    NOT NULL CHECK (cause IN ('user', 'undo', 'prune', 'admin', 'revert')),
  user_id         INTEGER NOT NULL,     -- actor; 0 for prune
  mark_user_id    INTEGER NOT NULL,     -- owner of the mark; for a move, its owner before
  mark_created_at INTEGER NOT NULL,     -- the mark's own time, so a removal can be undone exactly
  created_at      INTEGER NOT NULL
);
CREATE INDEX events_post ON events (post_id, id);
CREATE INDEX events_user ON events (user_id, created_at);

CREATE TABLE blocks (
  user_id    INTEGER PRIMARY KEY,
  reason     TEXT    NOT NULL,
  created_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER                    -- NULL: until lifted
);

CREATE TABLE auth_events (              -- one row per verify attempt; kept 30 days
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL,
  outcome    TEXT    NOT NULL,
  ip_hash    TEXT    NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX auth_events_user ON auth_events (user_id, created_at);
CREATE INDEX auth_events_ip   ON auth_events (ip_hash, created_at);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

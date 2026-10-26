-- `owner` had DEFAULT 'dev@local' (SQLite's ADD COLUMN NOT NULL needs one), so an
-- INSERT that forgot the owner landed silently on the development identity.
-- Rebuild the table with no default: a missing owner is now a constraint error.
-- `tasks_created_at` is subsumed by `(owner, created_at)` and is not recreated.
CREATE TABLE tasks_next (
  id TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  command_id TEXT,
  title TEXT NOT NULL,
  due TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high')),
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0, 1)),
  locked INTEGER NOT NULL DEFAULT 0 CHECK (locked IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

INSERT INTO tasks_next (id, owner, command_id, title, due, priority, done, locked, version, created_at)
  SELECT id, owner, command_id, title, due, priority, done, locked, version, created_at FROM tasks;

DROP TABLE tasks;
ALTER TABLE tasks_next RENAME TO tasks;

CREATE INDEX tasks_owner_created ON tasks (owner, created_at, id);
CREATE UNIQUE INDEX tasks_owner_command ON tasks (owner, command_id);

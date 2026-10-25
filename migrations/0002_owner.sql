-- Every task belongs to the Access identity that created it.
ALTER TABLE tasks ADD COLUMN owner TEXT NOT NULL DEFAULT 'dev@local';
CREATE INDEX IF NOT EXISTS tasks_owner_created ON tasks (owner, created_at);

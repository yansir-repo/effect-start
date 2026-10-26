-- Optimistic writes are compare-and-swap on `version`; create is idempotent
-- on a client-supplied command id. Existing rows start at version 1.
ALTER TABLE tasks ADD COLUMN version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE tasks ADD COLUMN command_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS tasks_owner_command ON tasks (owner, command_id);

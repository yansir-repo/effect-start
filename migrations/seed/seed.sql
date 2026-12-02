-- Demo data, never applied by `db:migrate`: `db:seed` loads it locally and
-- `scripts/seed-remote.mjs` on staging. `seed-locked` is a locked demo row: the
-- E2E checks it is server-rendered and frozen.
-- Rows belong to `e2e@effect-start.test`, the E2E identity (`scripts/session.mjs`).
-- REPLACE, so an earlier owner of these ids (an older identity) is taken over.
INSERT OR REPLACE INTO tasks (id, owner, title, due, priority, done, locked, created_at) VALUES
  ('seed-normal', 'e2e@effect-start.test', 'Read the README', '2026-12-31T00:00:00.000Z', 'medium', 0, 0, '2026-01-01T00:00:00.000Z'),
  ('seed-locked', 'e2e@effect-start.test', 'Locked task (lock demo)', '2026-12-31T00:00:00.000Z', 'high', 0, 1, '2026-01-02T00:00:00.000Z');

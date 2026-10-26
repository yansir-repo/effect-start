-- Local demo data. `db:migrate` never runs this; `db:seed` does.
-- `seed-locked` is the deterministic server-side failure used by the optimistic
-- rollback E2E: toggling it returns a TaskError and the UI must return to `done=0`.
-- Rows belong to `dev@local`, the identity local `cf dev` resolves to.
INSERT OR IGNORE INTO tasks (id, owner, title, due, priority, done, locked, created_at) VALUES
  ('seed-normal', 'dev@local', 'Read the README', '2026-12-31T00:00:00.000Z', 'medium', 0, 0, '2026-01-01T00:00:00.000Z'),
  ('seed-locked', 'dev@local', 'Locked task (optimistic rollback demo)', '2026-12-31T00:00:00.000Z', 'high', 0, 1, '2026-01-02T00:00:00.000Z');

import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Layer } from "effect";
import type { SqlClient } from "effect/sql";
import { requestEnvironment } from "../environment.ts";
import type { CurrentUser, User } from "../user.ts";

/**
 * Test-only: a real SQLite database with every migration applied in order, and
 * a D1 binding over it with just the surface `@effect/sql-d1` uses. Tests run
 * the production SQL and the production service code against it.
 */
export const migratedDatabase = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  const dir = path.join(import.meta.dirname, "../../../../migrations");
  for (const file of fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
  }
  return db;
};

export const d1Over = (db: DatabaseSync): D1Database => {
  const prepare = (sql: string) => {
    const statement = db.prepare(sql);
    const bound = (params: ReadonlyArray<unknown>) => ({
      all: () =>
        Promise.resolve({
          results: statement.all(...(params as Array<never>)),
          success: true,
          meta: {},
        }),
      raw: () => {
        statement.setReturnArrays(true);
        const rows = statement.all(...(params as Array<never>));
        statement.setReturnArrays(false);
        return Promise.resolve(rows);
      },
      run: () =>
        Promise.resolve({ success: true, meta: statement.run(...(params as Array<never>)) }),
    });
    return { ...bound([]), bind: (...params: ReadonlyArray<unknown>) => bound(params) };
  };
  return { prepare } as unknown as D1Database;
};

/** A request's environment, the one `requestLayer` builds, over the test database. */
export const testRequestLayer = (
  db: DatabaseSync,
  user: User,
  spanAttributeKeys: ReadonlyArray<string>,
): Layer.Layer<SqlClient.SqlClient | CurrentUser> =>
  requestEnvironment(d1Over(db), user, spanAttributeKeys);

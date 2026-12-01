import { Layer } from "effect";
import type { SqlClient } from "effect/sql";
import { D1Live } from "./d1.ts";
import { SpanLogger } from "./telemetry.ts";
import { CurrentUser, type User } from "./user.ts";

/**
 * A request's environment over a D1 binding: the database, the verified user
 * and the span logger. `requestLayer` (`runtime.ts`) applies it to the
 * Worker's binding and the tests to SQLite, so both run one definition.
 */
export const requestEnvironment = (
  db: D1Database,
  user: User,
): Layer.Layer<SqlClient.SqlClient | CurrentUser> =>
  Layer.mergeAll(D1Live(db), Layer.succeed(CurrentUser, user), SpanLogger);

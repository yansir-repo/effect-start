import { Layer } from "effect";
import type { SqlClient } from "effect/sql";
import { D1Live } from "./d1.ts";
import { spanLogger } from "./telemetry.ts";
import { CurrentUser, type User } from "./user.ts";

/**
 * A request's environment over a D1 binding: the database, the verified user
 * and the span logger, keeping the span attributes in `spanAttributeKeys`
 * (the app's list, `src/app/telemetry.ts`). `requestLayer` (`runtime.ts`) applies it to the
 * Worker's binding and the tests to SQLite, so both run one definition.
 */
export const requestEnvironment = (
  db: D1Database,
  user: User,
  spanAttributeKeys: ReadonlyArray<string>,
): Layer.Layer<SqlClient.SqlClient | CurrentUser> =>
  Layer.mergeAll(D1Live(db), Layer.succeed(CurrentUser, user), spanLogger(spanAttributeKeys));

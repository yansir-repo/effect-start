import { D1Client } from "@effect/sql-d1";
import { Layer } from "effect";

/**
 * The request-scoped D1 client. One layer per request: the binding is
 * request-scoped, and the driver caches prepared statements inside it.
 * `orDie`: a missing/invalid D1 binding is a deployment defect, not a value.
 */
export const D1Live = (db: D1Database) =>
  D1Client.layer({ db }).pipe(Layer.orDie);

import { Context, Effect, Layer } from "effect";

export type Row = Readonly<Record<string, unknown>>;

/** The slice of D1 the board uses; a D1 session also satisfies it. */
export type D1Like = Pick<D1Database, "prepare">;

export class Db extends Context.Service<
  Db,
  {
    readonly all: (
      sql: string,
      params?: ReadonlyArray<unknown>,
    ) => Effect.Effect<ReadonlyArray<Row>>;
    readonly first: (
      sql: string,
      params?: ReadonlyArray<unknown>,
    ) => Effect.Effect<Row | undefined>;
    readonly run: (
      sql: string,
      params?: ReadonlyArray<unknown>,
    ) => Effect.Effect<void>;
  }
>()("effect-start/Db") {}

export const DbLive = (d1: D1Like): Layer.Layer<Db> =>
  Layer.succeed(Db, {
    all: (sql, params = []) =>
      Effect.promise(() =>
        d1
          .prepare(sql)
          .bind(...params)
          .all<Row>(),
      ).pipe(Effect.map((result) => result.results)),
    first: (sql, params = []) =>
      Effect.promise(() =>
        d1
          .prepare(sql)
          .bind(...params)
          .first<Row>(),
      ).pipe(Effect.map((row) => row ?? undefined)),
    run: (sql, params = []) =>
      Effect.promise(() =>
        d1
          .prepare(sql)
          .bind(...params)
          .run(),
      ).pipe(Effect.asVoid),
  });

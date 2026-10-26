import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "@effect/vitest";
import { Arbitrary, Effect, Layer, Schema } from "effect";
import { matchesQuery } from "../shared/query.ts";
import { resolveQuery, type TaskFilter } from "../shared/tasks.ts";
import { D1Live } from "./d1.ts";
import { listTasks } from "./tasks.ts";
import { CurrentUser } from "./user.ts";

/**
 * The SQL predicate (`whereFor` + `ORDER BY`) and the client predicate
 * (`matchesQuery` + `(createdAt, id)` order) are claimed to be one relation.
 * This proves it on arbitrary data against real SQLite, through the real
 * `listTasks`, with every migration applied in order.
 */

/** A D1 binding over node:sqlite: just the surface `@effect/sql-d1` uses. */
const d1Over = (db: DatabaseSync): D1Database => {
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

const migrated = (): DatabaseSync => {
  const db = new DatabaseSync(":memory:");
  const dir = path.join(import.meta.dirname, "../../migrations");
  for (const file of fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .sort()) {
    db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
  }
  return db;
};

/** Characters that break naive matching: case, non-ASCII case, LIKE wildcards, the escape. */
const Char = Arbitrary.schema(Schema.Literals(["a", "A", "é", "É", "%", "_", "\\", " ", "x"]));
const text = (max: number) =>
  Arbitrary.map(Arbitrary.array(Char, { maxLength: max }), (chars) => chars.join(""));

const Row = Arbitrary.all({
  title: Arbitrary.filter(text(5), (title) => title.length > 0),
  done: Arbitrary.schema(Schema.Boolean),
  // Few distinct timestamps, so `created_at` ties are common and `id` must break them.
  day: Arbitrary.schema(Schema.Literals([1, 2, 3])),
});

const Case = Arbitrary.all({
  rows: Arbitrary.array(Row, { maxLength: 12 }),
  status: Arbitrary.schema(Schema.Literals(["open", "done", "all"])),
  q: text(2),
});

let owners = 0;

describe("listTasks ≡ matchesQuery", () => {
  const db = migrated();
  const layer = (owner: string) =>
    Layer.mergeAll(D1Live(d1Over(db)), Layer.succeed(CurrentUser, { id: owner, kind: "person" }));

  it.effect.prop("the server page is the client's filter, in the same order", [Case], ([sample]) =>
    Effect.gen(function* () {
      const owner = `prop-${(owners += 1)}`;
      const rows = sample.rows.map((row, index) => ({
        ...row,
        id: `${owner}:${(index * 7) % 5}-${String(index).padStart(2, "0")}`,
        createdAt: `2026-01-0${row.day}T00:00:00.000Z`,
      }));
      const insert = db.prepare(
        `INSERT INTO tasks (id, owner, title, due, priority, done, locked, version, created_at)
         VALUES (?, ?, ?, '2026-12-31T00:00:00.000Z', 'low', ?, 0, 1, ?)`,
      );
      for (const row of rows) insert.run(row.id, owner, row.title, row.done ? 1 : 0, row.createdAt);

      const filter: TaskFilter = {
        status: sample.status === "all" ? undefined : sample.status,
        q: sample.q.trim() === "" ? undefined : sample.q.trim(),
        pageSize: 100,
      };
      const page = yield* listTasks(filter).pipe(Effect.provide(layer(owner)));

      const query = resolveQuery(filter);
      const expected = rows
        .filter((row) => matchesQuery(row, query))
        .sort((a, b) =>
          a.createdAt === b.createdAt ? (a.id < b.id ? -1 : 1) : a.createdAt < b.createdAt ? -1 : 1,
        )
        .map((row) => row.id);

      expect(page.tasks.map((task) => task.id)).toEqual(expected);
      expect(page.total).toBe(expected.length);
    }),
  );

  it.effect("the row codec decodes SQLite's 0/1 and created_at", () =>
    Effect.gen(function* () {
      db.prepare(
        `INSERT INTO tasks (id, owner, title, due, priority, done, locked, version, created_at)
         VALUES ('codec', 'codec-owner', 'T', 'd', 'high', 1, 1, 3, 'c')`,
      ).run();
      const page = yield* listTasks({}).pipe(Effect.provide(layer("codec-owner")));
      expect(page.tasks).toEqual([
        {
          id: "codec",
          title: "T",
          due: "d",
          priority: "high",
          done: true,
          locked: true,
          version: 3,
          createdAt: "c",
        },
      ]);
    }),
  );
});

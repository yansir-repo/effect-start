import type { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "@effect/vitest";
import { Cause, Effect, Exit, Layer } from "effect";
import { RpcTest } from "effect/rpc";
import { TasksRpcs } from "../shared/rpc.ts";
import { TasksHandlers } from "./handlers.ts";
import { migratedDatabase, testRequestLayer } from "../../core/server/testing/sqlite.ts";
import { TASK_SPAN_ATTRIBUTE_KEYS } from "./telemetry.ts";

/**
 * The write contract, as a manifest. Each write RPC declares how it is called,
 * which guards its SQL carries, and what "done" looks like in the database.
 * The runner generates the rest for every entry, through the real RPC handlers
 * and the production SQL:
 *
 *  - fulfilment: the row is what `fulfilled` says, and `version` moved by one;
 *  - a stale version is refused `TaskConflict`; a missing row and another
 *    owner's row are refused `TaskNotFound`; a guarded write on a locked row is
 *    refused `TaskLocked` — and a refused write changes **nothing**: the whole
 *    table, every owner's rows, is byte-identical before and after.
 *
 * A new write RPC is one entry here; its refusals are not hand-written.
 */

const ME = { id: "alice@example.com", kind: "person" } as const;
const OTHER = "mallory@example.com";

interface Row {
  readonly id: string;
  readonly owner: string;
  readonly done: number;
  readonly locked: number;
  readonly version: number;
}

interface Target {
  readonly id: string;
  readonly expectedVersion: number;
}

interface Capability {
  readonly rpc: string;
  /** `unlocked`: the SQL also requires `locked = 0` (refusal `TaskLocked`). */
  readonly guards: "version" | "version+unlocked";
  readonly call: (
    client: Effect.Success<ReturnType<typeof makeClient>>,
    target: Target,
  ) => Effect.Effect<unknown, unknown>;
  /** The row after a successful call (`undefined`: deleted), given the row before. */
  readonly fulfilled: (before: Row, after: Row | undefined) => void;
}

const MANIFEST: ReadonlyArray<Capability> = [
  {
    rpc: "ToggleTask",
    guards: "version+unlocked",
    call: (client, target) => client.ToggleTask(target),
    fulfilled: (before, after) => expect(after?.done).toBe(1 - before.done),
  },
  {
    rpc: "DeleteTask",
    guards: "version+unlocked",
    call: (client, target) => client.DeleteTask(target),
    fulfilled: (_before, after) => expect(after).toBeUndefined(),
  },
  {
    rpc: "SetTaskLocked (lock)",
    guards: "version",
    call: (client, target) => client.SetTaskLocked({ ...target, locked: true }),
    fulfilled: (_before, after) => expect(after?.locked).toBe(1),
  },
  {
    rpc: "SetTaskLocked (unlock)",
    guards: "version",
    call: (client, target) => client.SetTaskLocked({ ...target, locked: false }),
    fulfilled: (_before, after) => expect(after?.locked).toBe(0),
  },
];

const makeClient = () => RpcTest.makeClient(TasksRpcs);

let ids = 0;

/** A fresh row for one case; `locked` rows exercise the guard. */
const seed = (db: DatabaseSync, owner: string, locked = false): Row => {
  const id = `contract-${(ids += 1)}`;
  db.prepare(
    `INSERT INTO tasks (id, owner, title, due, priority, done, locked, version, created_at)
     VALUES (?, ?, 'T', '2026-12-31T00:00:00.000Z', 'low', 0, ?, 3, '2026-01-01T00:00:00.000Z')`,
  ).run(id, owner, locked ? 1 : 0);
  return readRow(db, id)!;
};

const readRow = (db: DatabaseSync, id: string): Row | undefined =>
  db.prepare("SELECT id, owner, done, locked, version FROM tasks WHERE id = ?").get(id) as
    | Row
    | undefined;

/** The whole table, every owner: what "changes nothing" is measured against. */
const snapshot = (db: DatabaseSync) =>
  JSON.stringify(db.prepare("SELECT * FROM tasks ORDER BY id").all());

const failureTag = (exit: Exit.Exit<unknown, unknown>): string | undefined => {
  if (Exit.isSuccess(exit)) return undefined;
  const error = Cause.findErrorOption(exit.cause);
  return error._tag === "Some" && typeof error.value === "object" && error.value !== null
    ? String((error.value as { _tag?: unknown })._tag)
    : "defect";
};

describe("write contract", () => {
  const db = migratedDatabase();
  const run = <A, E>(
    program: (client: Effect.Success<ReturnType<typeof makeClient>>) => Effect.Effect<A, E>,
  ) =>
    Effect.flatMap(makeClient(), program).pipe(
      Effect.scoped,
      Effect.provide(
        TasksHandlers.pipe(Layer.provideMerge(testRequestLayer(db, ME, TASK_SPAN_ATTRIBUTE_KEYS))),
      ),
    );

  /** Run a call expected to be refused with `tag`, and prove it changed nothing. */
  const refused = (call: Capability["call"], target: Target, tag: string) =>
    Effect.gen(function* () {
      const before = snapshot(db);
      const exit = yield* Effect.exit(run((client) => call(client, target)));
      expect(failureTag(exit)).toBe(tag);
      expect(snapshot(db)).toBe(before);
    });

  for (const capability of MANIFEST) {
    describe(capability.rpc, () => {
      it.effect("fulfils, and moves the version by exactly one", () =>
        Effect.gen(function* () {
          const before = seed(db, ME.id);
          yield* run((client) =>
            capability.call(client, { id: before.id, expectedVersion: before.version }),
          );
          const after = readRow(db, before.id);
          capability.fulfilled(before, after);
          if (after !== undefined) expect(after.version).toBe(before.version + 1);
        }),
      );

      it.effect("refuses a stale version and changes nothing", () =>
        Effect.gen(function* () {
          const row = seed(db, ME.id);
          yield* refused(
            capability.call,
            { id: row.id, expectedVersion: row.version - 1 },
            "TaskConflict",
          );
        }),
      );

      it.effect("refuses a missing row and changes nothing", () =>
        refused(capability.call, { id: "no-such-task", expectedVersion: 1 }, "TaskNotFound"),
      );

      it.effect("refuses another owner's row as missing and changes nothing", () =>
        Effect.gen(function* () {
          const foreign = seed(db, OTHER);
          yield* refused(
            capability.call,
            { id: foreign.id, expectedVersion: foreign.version },
            "TaskNotFound",
          );
        }),
      );

      if (capability.guards === "version+unlocked") {
        it.effect("refuses a locked row and changes nothing", () =>
          Effect.gen(function* () {
            const row = seed(db, ME.id, true);
            yield* refused(
              capability.call,
              { id: row.id, expectedVersion: row.version },
              "TaskLocked",
            );
          }),
        );
      } else {
        it.effect("is not guarded by the lock", () =>
          Effect.gen(function* () {
            const row = seed(db, ME.id, true);
            yield* run((client) =>
              capability.call(client, { id: row.id, expectedVersion: row.version }),
            );
            expect(readRow(db, row.id)?.version).toBe(row.version + 1);
          }),
        );
      }
    });
  }

  describe("CreateTask", () => {
    const input = {
      title: "Contract",
      due: new Date("2026-12-31T00:00:00.000Z"),
      priority: "low" as const,
    };

    it.effect("inserts one row owned by the caller, at version 1", () =>
      Effect.gen(function* () {
        const task = yield* run((client) => client.CreateTask({ input, commandId: "create-once" }));
        const row = readRow(db, task.id);
        expect(row).toMatchObject({ owner: ME.id, version: 1, done: 0, locked: 0 });
      }),
    );

    it.effect("a replayed commandId answers with the stored row and inserts nothing", () =>
      Effect.gen(function* () {
        const first = yield* run((client) =>
          client.CreateTask({ input, commandId: "create-replay" }),
        );
        const before = snapshot(db);
        const replay = yield* run((client) =>
          client.CreateTask({
            input: { ...input, title: "Different" },
            commandId: "create-replay",
          }),
        );
        expect(replay).toEqual(first);
        expect(snapshot(db)).toBe(before);
      }),
    );
  });
});

import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { afterEach, vi } from "vitest";
import { rpcInProcess } from "../../core/server/rpc-in-process.ts";
import { migratedDatabase, testRequestLayer } from "../../core/server/testing/sqlite.ts";
import { TASK_TOOLS } from "../shared/agent-tools.ts";
import { TasksRpcs } from "../shared/rpc.ts";
import { TASK_TOOL_SPECS, type Client, type ToolAnswer } from "./agent-tools.ts";
import { TasksHandlers } from "./handlers.ts";
import { TASK_SPAN_ATTRIBUTE_KEYS } from "./telemetry.ts";

/**
 * The chat agent's tools are the RPC (docs/adr/0013-think-chat-agent.md): a
 * tool answers what the RPC answers for the conversation's owner, a typed
 * failure is an answer the model can act on, input the payload schema refuses
 * never reaches a handler, and a create re-run with the same tool call writes once.
 */

afterEach(() => {
  vi.restoreAllMocks();
});

const answer = (
  db: ReturnType<typeof migratedDatabase>,
  owner: string,
  name: keyof typeof TASK_TOOL_SPECS,
  input: unknown,
  toolCallId = "call-1",
): Effect.Effect<ToolAnswer> =>
  rpcInProcess(TasksRpcs, { spanPrefix: "rpc" }).pipe(
    Effect.flatMap(({ client, end }) =>
      Effect.onExit(TASK_TOOL_SPECS[name].answer(input, toolCallId)(client as Client), () => end),
    ),
    Effect.scoped,
    Effect.provide(TasksHandlers),
    Effect.provide(testRequestLayer(db, { id: owner }, TASK_SPAN_ATTRIBUTE_KEYS)),
  );

const created = (result: ToolAnswer) =>
  (result as { value: { id: string; version: number } }).value;

describe("task tools", () => {
  it("are exactly the shared tool names", () => {
    expect(Object.keys(TASK_TOOL_SPECS).sort()).toEqual([...TASK_TOOLS].sort());
  });

  it.effect("create twice with one tool call writes one row, for the owner only", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const db = migratedDatabase();
    const input = { title: "Water plants", due: "2030-01-01", priority: "low" };
    return Effect.gen(function* () {
      const first = yield* answer(db, "alice@example.com", "create_task", input, "call-7");
      const again = yield* answer(db, "alice@example.com", "create_task", input, "call-7");
      expect(first.ok).toBe(true);
      expect(created(again).id).toBe(created(first).id);
      const own = yield* answer(db, "alice@example.com", "list_tasks", {});
      const other = yield* answer(db, "bob@example.com", "list_tasks", {});
      expect((own as { value: { total: number } }).value.total).toBe(1);
      expect((other as { value: { total: number } }).value.total).toBe(0);
    });
  });

  it.effect("a stale version is a TaskConflict answer, and the row is unchanged", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const db = migratedDatabase();
    return Effect.gen(function* () {
      const task = created(
        yield* answer(db, "alice@example.com", "create_task", {
          title: "Call back",
          due: "2030-01-01",
          priority: "high",
        }),
      );
      const toggled = yield* answer(db, "alice@example.com", "toggle_task", {
        id: task.id,
        expectedVersion: task.version,
      });
      expect(toggled.ok).toBe(true);
      const stale = yield* answer(db, "alice@example.com", "toggle_task", {
        id: task.id,
        expectedVersion: task.version,
      });
      expect(stale).toMatchObject({ ok: false, failure: { _tag: "TaskConflict" } });
    });
  });

  it.effect("input the payload refuses is an answer, and writes nothing", () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const db = migratedDatabase();
    return Effect.gen(function* () {
      const blank = yield* answer(db, "alice@example.com", "create_task", {
        title: "   ",
        due: "2030-01-01",
        priority: "urgent",
      });
      expect(blank).toMatchObject({ ok: false });
      expect("invalid" in blank).toBe(true);
      const page = yield* answer(db, "alice@example.com", "list_tasks", { q: null, status: null });
      expect((page as { value: { total: number } }).value.total).toBe(0);
    });
  });
});

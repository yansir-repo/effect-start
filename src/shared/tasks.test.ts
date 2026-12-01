import { Schema } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { CreateTaskInput, newestTask, sameShown, Task, TaskFilter } from "./tasks.ts";

const task: Task = {
  id: "t1",
  title: "Ship it",
  due: "2026-12-31T00:00:00.000Z",
  priority: "high",
  done: false,
  locked: false,
  version: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("CreateTaskInput", () => {
  it("decodes the form's date string into a Date", () => {
    const decoded = Schema.decodeUnknownSync(CreateTaskInput)({
      title: "Ship it",
      due: "2026-12-31",
      priority: "high",
    });
    expect(decoded.due).toBeInstanceOf(Date);
    expect(decoded.due.toISOString()).toBe("2026-12-31T00:00:00.000Z");
  });

  it("encodes the Date back to the RPC wire string", () => {
    const encoded = Schema.encodeSync(CreateTaskInput)({
      title: "Ship it",
      due: new Date("2026-12-31T00:00:00.000Z"),
      priority: "high",
    });
    expect(encoded.due).toBe("2026-12-31T00:00:00.000Z");
  });

  it("trims the title by decoding, so whitespace alone is blank", () => {
    const decoded = Schema.decodeUnknownSync(CreateTaskInput)({
      title: "  Ship it  ",
      due: "2026-12-31",
      priority: "high",
    });
    expect(decoded.title).toBe("Ship it");
    expect(() =>
      Schema.decodeUnknownSync(CreateTaskInput)({
        title: "   ",
        due: "2026-12-31",
        priority: "high",
      }),
    ).toThrow();
  });

  it("rejects a blank title and an unknown priority", () => {
    expect(() =>
      Schema.decodeUnknownSync(CreateTaskInput)({
        title: "",
        due: "2026-12-31",
        priority: "high",
      }),
    ).toThrow();
    expect(() =>
      Schema.decodeUnknownSync(CreateTaskInput)({
        title: "ok",
        due: "2026-12-31",
        priority: "urgent",
      }),
    ).toThrow();
  });
});

describe("Task", () => {
  it("round-trips the wire shape", () => {
    expect(Schema.decodeUnknownSync(Task)(task)).toEqual(task);
  });
});

describe("server snapshots of a row", () => {
  const v1 = task;
  const v2: Task = { ...task, done: true, version: 2 };
  const v3: Task = { ...task, done: false, locked: true, version: 3 };

  it("newestTask is the highest version, in any order, ignoring absent snapshots", () => {
    for (const order of [
      [v1, v2, v3],
      [v3, v1, v2],
      [undefined, v2, v3, undefined, v1],
    ]) {
      expect(newestTask(order)).toBe(v3);
    }
    expect(newestTask([undefined, undefined])).toBeUndefined();
  });

  it("sameShown ignores version only", () => {
    // An optimistic toggle of v1 shows v2's state with v1's version.
    expect(sameShown({ ...v1, done: true }, v2)).toBe(true);
    expect(sameShown(v1, v2)).toBe(false);
    for (const field of ["title", "due", "createdAt", "id"] as const) {
      expect(sameShown(v1, { ...v1, [field]: "other" })).toBe(false);
    }
    expect(sameShown(v1, { ...v1, priority: "low" })).toBe(false);
    expect(sameShown(v1, { ...v1, locked: true })).toBe(false);
  });
});

/**
 * `/table` renders every row of a page, on the server too, because a page is
 * bounded (docs/adr/0008-table-full-ssr.md). This is the bound that decision
 * was measured at; raising `TaskFilter.pageSize` past it reopens the decision.
 */
const TABLE_FULL_RENDER_ROWS = 100;

describe("page size bound (ADR 0008)", () => {
  const decodes = (pageSize: number) =>
    Schema.decodeUnknownExit(TaskFilter)({ pageSize })._tag === "Success";

  it("TaskFilter accepts a page the table may fully render, and nothing larger", () => {
    expect(decodes(TABLE_FULL_RENDER_ROWS)).toBe(true);
    expect(
      decodes(TABLE_FULL_RENDER_ROWS + 1),
      "pageSize may exceed the rows /table renders without virtualization: revisit docs/adr/0008-table-full-ssr.md",
    ).toBe(false);
  });
});

import { Schema } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { CreateTaskInput, Task, TaskFilter } from "./tasks.ts";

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

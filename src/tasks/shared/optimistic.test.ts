import { describe, expect, it } from "vitest";
import { insertIntoPage, removeFromPage, setLockedInPage, togglePage } from "./optimistic.ts";
import type { Task, TaskPage } from "./tasks.ts";

const base: Task = {
  id: "a",
  title: "A",
  due: "2026-12-31T00:00:00.000Z",
  priority: "medium",
  done: false,
  locked: false,
  version: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
};
const other: Task = { ...base, id: "b", title: "B" };
const page = (tasks: ReadonlyArray<Task>, total: number, n = 1, size = 2): TaskPage => ({
  tasks,
  total,
  page: n,
  pageSize: size,
});
const all = { status: undefined, q: "" };

describe("optimistic page reducers", () => {
  it("toggles only the matching task and leaves versions to the server", () => {
    const next = togglePage(page([base, other], 2), "a");
    expect(next.tasks.map((task) => [task.done, task.version])).toEqual([
      [true, 1],
      [false, 1],
    ]);
    expect(next.total).toBe(2);
  });

  it("sets the lock state of one task and leaves versions to the server", () => {
    const next = setLockedInPage(page([base, other], 2), "b", true);
    expect(next.tasks.map((task) => [task.locked, task.version])).toEqual([
      [false, 1],
      [true, 1],
    ]);
  });

  it("removes a row and its count together", () => {
    expect(removeFromPage(page([base, other], 5), "a")).toEqual(page([other], 4));
    expect(removeFromPage(page([base], 5), "zzz")).toEqual(page([base], 5));
  });

  it("appends a new row only on the page that holds index `total`", () => {
    const fresh = { ...base, id: "tmp:1" };
    // total 1, page size 2: index 1 is on page 1.
    expect(insertIntoPage(page([base], 1), fresh, all)).toEqual(page([base, fresh], 2));
    // total 2: index 2 is on page 2, so page 1 only counts it.
    expect(insertIntoPage(page([base, other], 2), fresh, all)).toEqual(page([base, other], 3));
    expect(insertIntoPage(page([], 2, 2), fresh, all)).toEqual(page([fresh], 3, 2));
  });

  it("neither shows nor counts a row the query excludes", () => {
    const fresh = { ...base, id: "tmp:1" };
    const before = page([base], 1);
    expect(insertIntoPage(before, fresh, { status: "done", q: "" })).toBe(before);
    expect(insertIntoPage(before, fresh, { status: undefined, q: "zzz" })).toBe(before);
  });
});

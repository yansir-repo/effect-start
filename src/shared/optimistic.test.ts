import { describe, expect, it } from "vitest";
import { removeTaskFromList, replaceTaskInList, toggleTaskInList } from "./optimistic.ts";
import type { Task } from "./tasks.ts";

const base: Task = {
  id: "a",
  title: "A",
  due: "2026-12-31T00:00:00.000Z",
  priority: "medium",
  done: false,
  locked: false,
  createdAt: "2026-01-01T00:00:00.000Z",
};
const other: Task = { ...base, id: "b", title: "B" };

describe("optimistic task reducers", () => {
  it("toggles only the matching task", () => {
    const next = toggleTaskInList([base, other], "a");
    expect(next[0]?.done).toBe(true);
    expect(next[1]?.done).toBe(false);
  });

  it("removes only the matching task", () => {
    expect(removeTaskFromList([base, other], "a")).toEqual([other]);
  });

  it("replaces only the matching task", () => {
    const done = { ...base, done: true };
    expect(replaceTaskInList([base, other], done)).toEqual([done, other]);
  });
});

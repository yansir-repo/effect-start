import { describe, expect, it } from "vitest";
import { tasksToCsv } from "./csv.ts";
import type { Task } from "./tasks.ts";

const task: Task = {
  id: "t1",
  title: '=HYPERLINK("x")',
  due: "2026-12-31T00:00:00.000Z",
  priority: "high",
  done: true,
  locked: false,
  version: 3,
  createdAt: "2026-01-01T00:00:00.000Z",
};

describe("tasksToCsv", () => {
  it("writes the header and one neutralized row per task", () => {
    expect(tasksToCsv([task])).toBe(
      'id,title,due,priority,done,locked,createdAt\nt1,"\'=HYPERLINK(""x"")",2026-12-31T00:00:00.000Z,high,true,false,2026-01-01T00:00:00.000Z',
    );
  });
});

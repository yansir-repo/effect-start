import { Cause } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { TaskConflict, TaskLocked, TaskNotFound } from "../shared/tasks.ts";
import { isStale } from "./stale.ts";

describe("isStale", () => {
  it("a conflict or a missing row means the page is stale; a lock does not", () => {
    expect(isStale(Cause.fail(new TaskConflict({ id: "t1", message: "x" })))).toBe(true);
    expect(isStale(Cause.fail(new TaskNotFound({ id: "t1", message: "x" })))).toBe(true);
    expect(isStale(Cause.fail(new TaskLocked({ id: "t1", message: "x" })))).toBe(false);
  });
});

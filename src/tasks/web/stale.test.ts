import { describe, expect, it } from "vitest";
import { isStale } from "./stale.ts";

describe("isStale", () => {
  it("a conflict or a missing row means the page is stale; a lock does not", () => {
    expect(isStale({ _tag: "TaskConflict" })).toBe(true);
    expect(isStale({ _tag: "TaskNotFound" })).toBe(true);
    expect(isStale({ _tag: "TaskLocked" })).toBe(false);
  });
});

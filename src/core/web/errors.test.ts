import { Cause } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { TaskConflict, TaskLocked } from "../../tasks/shared/tasks.ts";
import { failureMessage, failureTag, isStale } from "./errors.ts";

describe("RPC failure helpers", () => {
  it("reads the tagged domain error and its message", () => {
    const cause = Cause.fail(new TaskLocked({ id: "t1", message: "locked" }));
    expect(failureTag(cause)).toBe("TaskLocked");
    expect(failureMessage(cause)).toBe("locked");
    expect(isStale(cause)).toBe(false);
  });

  it("treats a conflict as a stale page", () => {
    expect(isStale(Cause.fail(new TaskConflict({ id: "t1", message: "x" })))).toBe(true);
  });

  it("has nothing to say about an interrupted call", () => {
    expect(failureMessage(Cause.interrupt())).toBeUndefined();
  });

  it("falls back for an untyped transport failure", () => {
    expect(failureMessage(Cause.fail({ _tag: "RpcClientError" }))).toBe(
      "The request failed. Please retry.",
    );
  });
});

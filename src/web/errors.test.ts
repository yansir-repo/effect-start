import { Cause } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { TaskLocked } from "../shared/tasks.ts";
import { errorTag, isUnauthorized } from "./errors.ts";

describe("RPC failure helpers", () => {
  it("finds an HTTP 401 inside the RpcClientError wrapper", () => {
    const cause = Cause.fail({
      _tag: "RpcClientError",
      reason: {
        _tag: "StatusCodeError",
        response: { status: 401 },
      },
    });
    expect(isUnauthorized(cause)).toBe(true);
  });

  it("does not treat a 500 as unauthorized", () => {
    const cause = Cause.fail({
      _tag: "RpcClientError",
      reason: {
        _tag: "StatusCodeError",
        response: { status: 500 },
      },
    });
    expect(isUnauthorized(cause)).toBe(false);
  });

  it("reads the tagged domain error", () => {
    const cause = Cause.fail(new TaskLocked({ id: "t1", message: "locked" }));
    expect(errorTag(cause)).toBe("TaskLocked");
  });
});

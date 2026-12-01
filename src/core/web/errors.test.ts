import { Cause, Schema } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { failureMessage, failureTag } from "./errors.ts";

class Refused extends Schema.TaggedError<Refused>()("Refused", { message: Schema.String }) {}

describe("RPC failure helpers", () => {
  it("reads the tagged domain error and its message", () => {
    const cause = Cause.fail(new Refused({ message: "refused" }));
    expect(failureTag(cause)).toBe("Refused");
    expect(failureMessage(cause)).toBe("refused");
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

import { describe, expect, it } from "@effect/vitest";
import { opaquePositions } from "../../core/shared/opaque.ts";
import { TasksRpcs } from "./rpc.ts";

describe("TasksRpcs", () => {
  it("has no Unknown/Any position (the contract validates every field)", () => {
    expect(opaquePositions(TasksRpcs.requests.values())).toEqual([]);
  });
});

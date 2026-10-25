import { effectTsResolver } from "@hookform/resolvers/effect-ts";
import { describe, expect, it } from "vitest";
import { CreateTaskInput } from "../shared/tasks.ts";

const options = { fields: {}, shouldUseNativeValidation: false, criteriaMode: "all" as const };
const resolver = effectTsResolver(CreateTaskInput, undefined, { mode: "sync" });

describe("React Hook Form × Effect Schema", () => {
  it("hands the submit callback the decoded Type, not the form's Encoded values", async () => {
    const result = await resolver(
      { title: "Ship it", due: "2026-12-31", priority: "high" },
      {},
      options,
    );
    expect(result.errors).toEqual({});
    expect(result.values.due).toBeInstanceOf(Date);
  });

  it("returns field-keyed Effect issues without a decoded value", async () => {
    const result = await resolver(
      { title: "", due: "not-a-date", priority: "high" },
      {},
      options,
    );
    expect(Object.keys(result.errors).sort()).toEqual(["due", "title"]);
    expect(result.values).toEqual({});
  });
});

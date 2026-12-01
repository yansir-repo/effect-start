import { describe, expect, it } from "@effect/vitest";
import { speaksOtherContract } from "./contract-version.ts";

describe("speaksOtherContract", () => {
  it("judges only a request that names a contract, and only another one", () => {
    expect(speaksOtherContract(null, "abc")).toBe(false);
    expect(speaksOtherContract("abc", "abc")).toBe(false);
    expect(speaksOtherContract("def", "abc")).toBe(true);
    expect(speaksOtherContract("", "abc")).toBe(true);
  });
});

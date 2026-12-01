import { describe, expect, it } from "@effect/vitest";
import { newest } from "./versioned.ts";

describe("newest", () => {
  const v1 = { id: "r", version: 1 };
  const v2 = { id: "r", version: 2 };
  const v3 = { id: "r", version: 3 };

  it("is the highest version, in any order, ignoring absent snapshots", () => {
    for (const order of [
      [v1, v2, v3],
      [v3, v1, v2],
      [undefined, v2, v3, undefined, v1],
    ]) {
      expect(newest(order)).toBe(v3);
    }
    expect(newest([undefined, undefined])).toBeUndefined();
  });
});

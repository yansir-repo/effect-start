import { describe, expect, it } from "vitest";
import { formatDate } from "./locale.ts";

describe("formatDate", () => {
  it("formats the UTC calendar date, not the machine's timezone", () => {
    const text = formatDate("2026-12-31T00:00:00.000Z");
    expect(text).toContain("2026");
    expect(text).toContain("Dec");
    expect(text).toContain("31");
  });
});

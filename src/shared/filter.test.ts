import { describe, expect, it } from "vitest";
import { matchesTaskFilter } from "./filter.ts";

const task = { title: "Ship the README", done: false };

describe("matchesTaskFilter", () => {
  it("matches the status filter", () => {
    expect(matchesTaskFilter(task, { status: "open" })).toBe(true);
    expect(matchesTaskFilter(task, { status: "done" })).toBe(false);
  });

  it("matches a trimmed, case-insensitive title query", () => {
    expect(matchesTaskFilter(task, { q: "  readme " })).toBe(true);
    expect(matchesTaskFilter(task, { q: "deploy" })).toBe(false);
  });
});

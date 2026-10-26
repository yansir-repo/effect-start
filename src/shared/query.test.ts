import { describe, expect, it } from "vitest";
import { escapeLike, matchesQuery } from "./query.ts";

const task = { title: "Ship the README", done: false };

describe("matchesQuery", () => {
  it("matches the status filter", () => {
    expect(matchesQuery(task, { status: "open", q: "" })).toBe(true);
    expect(matchesQuery(task, { status: "done", q: "" })).toBe(false);
  });

  it("is a substring match that folds ASCII only, like SQLite LIKE", () => {
    expect(matchesQuery(task, { status: undefined, q: "readme" })).toBe(true);
    expect(matchesQuery(task, { status: undefined, q: "deploy" })).toBe(false);
    // SQLite does not fold non-ASCII letters; neither does the client.
    expect(matchesQuery({ title: "Éclair", done: false }, { status: undefined, q: "é" })).toBe(
      false,
    );
  });

  it("treats LIKE wildcards in the query as literal text", () => {
    expect(matchesQuery({ title: "50% done", done: false }, { status: undefined, q: "50%" })).toBe(
      true,
    );
    expect(matchesQuery({ title: "500 done", done: false }, { status: undefined, q: "50%" })).toBe(
      false,
    );
    expect(escapeLike("50%_a\\b")).toBe("50\\%\\_a\\\\b");
  });
});

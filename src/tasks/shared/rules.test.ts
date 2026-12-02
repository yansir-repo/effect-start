import { describe, expect, it } from "@effect/vitest";
import { Arbitrary, Option, Schema } from "effect";
import { parseFilter, searchText, TITLE_CONSTRAINTS } from "./rules.ts";
import { SearchText, TaskFilter, Title } from "./tasks.ts";

/**
 * The browser runs `rules.ts`, the server runs the schemas in `tasks.ts`
 * (docs/adr/0011-effect-stays-on-the-server.md). These properties make them
 * one relation: on arbitrary input, each plain rule accepts exactly what its
 * schema decodes, and produces the same value.
 */

const Char = Arbitrary.schema(
  Schema.Literals(["a", "Z", " ", "\t", "\n", " ", " ", "é", "%", "0"]),
);
/** Text of any length around the 120 limit, spaces at either end included. */
const Text = Arbitrary.map(
  Arbitrary.all({
    chars: Arbitrary.array(Char, { maxLength: 12 }),
    pad: Arbitrary.schema(Schema.Literals([0, 3, 115, 119, 120, 121, 130])),
    padChar: Arbitrary.schema(Schema.Literals([" ", "x"])),
  }),
  ({ chars, pad, padChar }) => padChar.repeat(pad) + chars.join(""),
);

/**
 * One search field: absent, one of its boundary values (valid or just
 * outside), or any other JSON value. Each field is usually valid, so a sample
 * with exactly one invalid field is common and a wrong bound cannot hide.
 */
const Field = <const L extends ReadonlyArray<string | number>>(boundary: L) =>
  Arbitrary.schema(
    Schema.Union([
      Schema.Undefined,
      Schema.Literals(boundary),
      Schema.Literals(boundary),
      Schema.Union([Schema.Number, Schema.String, Schema.Boolean, Schema.Null]),
    ]),
  );

const Search = Arbitrary.all({
  status: Field(["open", "done", "all", ""]),
  q: Arbitrary.schema(Schema.Union([Schema.Undefined, Schema.Number, Schema.Boolean])),
  text: Text,
  page: Field([1, 2, 99, 0, -1, 1.5, Number.MAX_SAFE_INTEGER]),
  pageSize: Field([1, 20, 99, 100, 101, 0, 2.5]),
  extra: Field(["x", 1]),
  useText: Arbitrary.schema(Schema.Literals([true, true, false])),
});

/** Absent and `undefined` fields are one thing to the router and to JSON. */
const canonical = (value: unknown) => JSON.stringify(value);

describe("rules.ts ≡ tasks.ts", () => {
  it.prop(
    "parseFilter is the TaskFilter decode",
    [Search],
    ([sample]) => {
      const raw = {
        status: sample.status,
        q: sample.useText ? sample.text : sample.q,
        page: sample.page,
        pageSize: sample.pageSize,
        extra: sample.extra,
      };
      const decoded = Option.getOrUndefined(Schema.decodeUnknownOption(TaskFilter)(raw));
      expect(canonical(parseFilter(raw))).toBe(canonical(decoded));
    },
    { arbitrary: { runs: 2_000 } },
  );

  it("parseFilter refuses what is not an object", () => {
    for (const raw of [null, undefined, 1, "q", [], [1]]) {
      const decoded = Option.getOrUndefined(Schema.decodeUnknownOption(TaskFilter)(raw));
      expect(canonical(parseFilter(raw))).toBe(canonical(decoded));
    }
  });

  it.prop(
    "searchText is the SearchText decode",
    [Text],
    ([text]) => {
      expect(searchText(text)).toBe(Option.getOrUndefined(Schema.decodeOption(SearchText)(text)));
    },
    { arbitrary: { runs: 1_000 } },
  );

  /**
   * The title input's HTML constraints, as the browser applies them: a
   * required value, at most `maxlength` UTF-16 units, and `pattern` matched
   * against the whole value with the `v` flag.
   */
  it.prop(
    "the title's HTML constraints accept exactly what Title decodes",
    [Text],
    ([text]) => {
      const browser =
        text !== "" &&
        text.length <= TITLE_CONSTRAINTS.maxLength &&
        new RegExp(`^(?:${TITLE_CONSTRAINTS.pattern})$`, "v").test(text);
      expect(browser).toBe(Option.isSome(Schema.decodeUnknownOption(Title)(text)));
    },
    { arbitrary: { runs: 1_000 } },
  );
});

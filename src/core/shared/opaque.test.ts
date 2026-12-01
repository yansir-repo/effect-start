import { Schema, SchemaTransformation } from "effect";
import { Rpc } from "effect/rpc";
import { describe, expect, it } from "@effect/vitest";
import { opaquePositions } from "./opaque.ts";
import { TasksRpcs } from "../../tasks/shared/rpc.ts";

/** A string on the type side whose encoded side is Unknown. */
const StringFromUnknown = Schema.Unknown.pipe(
  Schema.decodeTo(
    Schema.String,
    SchemaTransformation.transform<string, unknown>({ decode: String, encode: (value) => value }),
  ),
);

interface Tree {
  readonly value: unknown;
  readonly children: ReadonlyArray<Tree>;
}
const Tree: Schema.Codec<Tree> = Schema.Struct({
  value: Schema.Unknown,
  children: Schema.Array(Schema.suspend(() => Tree)),
});

describe("opaquePositions", () => {
  it("the shipped contract has none", () => {
    expect(opaquePositions(TasksRpcs.requests.values())).toEqual([]);
  });

  it("refuses Unknown/Any in every wire position, nested or not", () => {
    expect(
      opaquePositions([
        Rpc.make("Top", { payload: Schema.Unknown, success: Schema.Any }),
        Rpc.make("RecordValue", {
          payload: Schema.Struct({ meta: Schema.Record(Schema.String, Schema.Unknown) }),
        }),
        Rpc.make("Nested", {
          success: Schema.Struct({
            rows: Schema.Array(Schema.Union([Schema.String, Schema.Tuple([Schema.Any])])),
          }),
          error: Schema.Struct({ cause: Schema.optional(Schema.Unknown) }),
        }),
        Rpc.make("Encoded", { payload: Schema.Struct({ at: StringFromUnknown }) }),
        Rpc.make("Recursive", { payload: Tree }),
      ]),
    ).toEqual([
      "Top.payload: Unknown",
      "Top.success: Any",
      "RecordValue.payload.meta[*]: Unknown",
      "Nested.success.rows[]|1[0]: Any",
      "Nested.error.cause|0: Unknown",
      "Encoded.payload.at<encoded>: Unknown",
      "Recursive.payload.value: Unknown",
    ]);
  });

  it("accepts a contract of closed shapes", () => {
    expect(
      opaquePositions([
        Rpc.make("Closed", {
          payload: Schema.Struct({ tags: Schema.Record(Schema.String, Schema.Number) }),
          success: Schema.Array(Schema.Literals(["a", "b"])),
        }),
      ]),
    ).toEqual([]);
  });
});

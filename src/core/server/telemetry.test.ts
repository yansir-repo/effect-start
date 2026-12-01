import { Clock, Effect, Exit, Layer, Tracer } from "effect";
import { describe, expect, it } from "@effect/vitest";
import { spanTracer } from "./telemetry.ts";

describe("spanTracer", () => {
  it.effect("logs a span once, even when it is ended twice", () => {
    const lines: Array<unknown> = [];
    const tracer = Layer.succeed(
      Tracer.Tracer,
      spanTracer((line) => lines.push(line), []),
    );
    return Effect.useSpan("twice", (span) =>
      Clock.currentTimeNanos.pipe(
        Effect.map((now) => {
          span.end(now, Exit.void);
          span.end(now, Exit.void);
        }),
      ),
    ).pipe(
      Effect.provide(tracer),
      Effect.map(() => expect(lines).toHaveLength(1)),
    );
  });
});

import { Cause, Effect, Exit, Layer, Option, Tracer } from "effect";
import { TELEMETRY_NAMESPACE, type SpanAttributes } from "../shared/telemetry.ts";

/**
 * Server spans as structured logs. Every Effect span in a request — the RPC
 * server's per-call span, the service spans below, the SQL client's — ends
 * as one line `{ event: <span name>, effectStart: { traceId, spanId,
 * parentSpanId, durationMs, outcome, …allowlisted attributes } }`.
 *
 * Why a `Tracer`, not `tracing.enterSpan` from `cloudflare:workers`: an
 * Effect span starts and ends with its fiber (it may be interrupted, retried
 * or outlive a callback), while `enterSpan` is callback-scoped. A Tracer sees
 * exactly Effect's lifecycle and its `Exit`, so `outcome` is the failure's
 * `_tag` (`TaskConflict`), not "the callback threw".
 *
 * These spans are a separate tree from Cloudflare's automatic spans (the
 * invocation, `fetch`, D1 calls): the platform does not let a Worker read the
 * current span context or set a manual parent. Removal condition: when
 * Cloudflare exposes the active span context (or accepts a parent for
 * `enterSpan`), parent the root Effect span on the platform span and export
 * there instead of to logs.
 *
 * The Worker owns `traceId`: a parent propagated from outside the Worker (an
 * `ExternalSpan`, e.g. an RPC client's `traceId`/`spanId` on the request) is
 * not adopted, so no caller can choose or collide with the ids an operator
 * queries by.
 */

/** A `_tag` is an identifier by convention, not by type; the pattern makes it one. */
const TAG = /^[A-Za-z][\w]{0,63}$/;

const outcome = (exit: Exit.Exit<unknown, unknown>): string => {
  if (Exit.isSuccess(exit)) return "completed";
  const error = Cause.findErrorOption(exit.cause);
  if (Option.isSome(error)) {
    const tag: unknown =
      typeof error.value === "object" && error.value !== null
        ? (error.value as { readonly _tag?: unknown })._tag
        : undefined;
    return typeof tag === "string" && TAG.test(tag) ? tag : "failed";
  }
  return Cause.hasDies(exit.cause) ? "defect" : "interrupted";
};

const attributes = (span: Tracer.Span, allowed: ReadonlySet<string>) =>
  Object.fromEntries(
    [...span.attributes].filter(
      ([key, value]) =>
        allowed.has(key) &&
        (typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)),
    ),
  );

/** One span's log line. Exported for the tests; the tracer is its only caller in the Worker. */
export const spanLine = (
  span: Tracer.Span,
  endTime: bigint,
  exit: Exit.Exit<unknown, unknown>,
  allowed: ReadonlySet<string>,
) => {
  const parent = Option.getOrUndefined(span.parent);
  const startTime = span.status.startTime;
  return {
    event: span.name,
    [TELEMETRY_NAMESPACE]: {
      ...attributes(span, allowed),
      traceId: span.traceId,
      spanId: span.spanId,
      ...(parent === undefined ? {} : { parentSpanId: parent.spanId }),
      durationMs: Number(endTime - startTime) / 1e6,
      outcome: outcome(exit),
    },
  };
};

class LoggedSpan extends Tracer.NativeSpan {
  readonly #emit: (line: ReturnType<typeof spanLine>) => void;
  readonly #allowed: ReadonlySet<string>;
  constructor(
    options: Parameters<Tracer.Tracer["span"]>[0],
    emit: (line: ReturnType<typeof spanLine>) => void,
    allowed: ReadonlySet<string>,
  ) {
    super({ ...options, parent: Option.filter(options.parent, (p) => p._tag === "Span") });
    this.#emit = emit;
    this.#allowed = allowed;
  }
  /** A span ends once: a second `end` is ignored by `NativeSpan`, and so is its line. */
  override end(endTime: bigint, exit: Exit.Exit<unknown, unknown>): void {
    if (this.status._tag === "Ended") return;
    super.end(endTime, exit);
    if (this.sampled) this.#emit(spanLine(this, endTime, exit, this.#allowed));
  }
}

export const spanTracer = (
  emit: (line: ReturnType<typeof spanLine>) => void,
  allowedKeys: ReadonlyArray<string>,
): Tracer.Tracer => {
  const allowed = new Set(allowedKeys);
  return Tracer.make({ span: (options) => new LoggedSpan(options, emit, allowed) });
};

/**
 * Workers Logs indexes a logged object's fields; one line per ended span,
 * keeping only `allowedKeys` among the span's attributes (the app's list).
 */
export const spanLogger = (allowedKeys: ReadonlyArray<string>) =>
  Layer.succeed(
    Tracer.Tracer,
    spanTracer((line) => console.log(line), allowedKeys),
  );

/**
 * Name a service operation, typed by a domain's attribute keys: a domain binds
 * `tracedWith<ItsKey>()` once, so an unlisted key (a title, an owner) is a
 * compile error where the span is named, not a runtime drop.
 */
export const tracedWith =
  <K extends string>() =>
  (name: string, attributes?: SpanAttributes<K>) =>
  <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.withSpan(self, name, attributes === undefined ? {} : { attributes });

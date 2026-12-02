import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import { afterEach, vi } from "vitest";
import { SPAN_ATTRIBUTE_KEYS } from "../telemetry.ts";
import { rpcCall } from "./rpc-server.ts";
import { migratedDatabase, testRequestLayer } from "../../core/server/testing/sqlite.ts";

/**
 * The SSR loader's in-process RPC call (`rpcCall`, `src/core/server/rpc-in-process.ts`)
 * logs the span an HTTP call logs. The server must finish the request before
 * the in-process client ends: a scope closed earlier interrupts a request that
 * already answered, and its span says `interrupted`.
 */

interface Line {
  readonly event: string;
  readonly effectStart: Record<string, unknown>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("rpcCall", () => {
  it.effect("logs rpc.<Tag> completed, with the service span as its child", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    return rpcCall((client) => client.ListTasks({})).pipe(
      Effect.provide(
        testRequestLayer(migratedDatabase(), { id: "alice@example.com" }, SPAN_ATTRIBUTE_KEYS),
      ),
      Effect.map((page) => {
        expect(page.total).toBe(0);
        const lines = log.mock.calls.map(([line]) => line as Line);
        const call = lines.find((line) => line.event === "rpc.ListTasks")?.effectStart;
        const service = lines.find((line) => line.event === "tasks.list")?.effectStart;
        expect(call).toMatchObject({ "rpc.method": "ListTasks", outcome: "completed" });
        expect(service?.traceId).toBe(call?.traceId);
        expect(service?.parentSpanId).toBe(call?.spanId);
      }),
    );
  });
});

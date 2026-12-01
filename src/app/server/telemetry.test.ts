import { afterEach, describe, expect, it, vi } from "vitest";
import type { SpanAttributes } from "../../core/shared/telemetry.ts";
import type { TaskSpanAttributeKey } from "../../tasks/server/telemetry.ts";
import { traced } from "../../tasks/server/telemetry.ts";
import { SPAN_ATTRIBUTE_KEYS, TELEMETRY_KEYS } from "../telemetry.ts";
import { receiveBeacon } from "../../core/server/beacon.ts";
import { rpcWebHandler } from "./rpc-server.ts";
import { migratedDatabase, testRequestLayer } from "../../core/server/testing/sqlite.ts";

/**
 * Telemetry is payload-free and closed, measured on the production wiring:
 * the RPC web handler over the request environment (the same span logger the
 * Worker uses), and the beacon route's handler.
 */

const ME = { id: "alice@example.com", kind: "person" } as const;
const TITLE = "Quarterly plan for Acme";

interface Line {
  readonly event: string;
  readonly effectStart: Record<string, unknown>;
}

const logged = () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  return () => log.mock.calls.map(([line]) => line as Line);
};

afterEach(() => {
  vi.restoreAllMocks();
});

const rpcCall = (tag: string, payload: unknown) =>
  new Request("http://localhost/api/rpc", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ _tag: "Request", id: "1", tag, payload, headers: [] }),
  });

describe("server spans", () => {
  it("a stale write logs its outcome tag and ids, never the title, owner or message", async () => {
    const db = migratedDatabase();
    db.prepare(
      `INSERT INTO tasks (id, owner, title, due, priority, done, locked, version, created_at)
       VALUES ('t-1', ?, ?, '2026-12-31T00:00:00.000Z', 'low', 0, 0, 3, '2026-01-01T00:00:00.000Z')`,
    ).run(ME.id, TITLE);
    const lines = logged();
    const rpc = rpcWebHandler(testRequestLayer(db, ME, SPAN_ATTRIBUTE_KEYS));
    const response = await rpc.handler(rpcCall("ToggleTask", { id: "t-1", expectedVersion: 1 }));
    const body = await response.text();
    await rpc.dispose();
    expect(body).toContain("TaskConflict");

    const all = lines();
    const call = all.find((line) => line.event === "rpc.ToggleTask")?.effectStart;
    const service = all.find((line) => line.event === "tasks.toggle")?.effectStart;
    expect(call).toMatchObject({ "rpc.method": "ToggleTask", outcome: "TaskConflict" });
    expect(service).toMatchObject({ taskId: "t-1", expectedVersion: 1, outcome: "TaskConflict" });
    // One trace: the service span is the RPC span's child.
    expect(service?.traceId).toBe(call?.traceId);
    expect(service?.parentSpanId).toBe(call?.spanId);
    expect(call?.parentSpanId).toBeUndefined();
    expect(typeof service?.durationMs).toBe("number");

    // The SQL client's spans reach the same tracer, stripped to the allowlist.
    const sql = all.filter(
      (line) => line.event !== "rpc.ToggleTask" && line.event !== "tasks.toggle",
    );
    expect(sql.length).toBeGreaterThan(0);
    for (const line of all) {
      for (const key of Object.keys(line.effectStart)) expect(TELEMETRY_KEYS).toContain(key);
    }

    const text = JSON.stringify(all);
    for (const secret of [TITLE, ME.id, "another tab", "UPDATE tasks", "SELECT"]) {
      expect(text).not.toContain(secret);
    }
  });

  it("a span attribute outside the allowlist does not compile", () => {
    // @ts-expect-error `title` is not a span attribute key
    const title: SpanAttributes<TaskSpanAttributeKey> = { title: TITLE };
    // @ts-expect-error `owner` is not a span attribute key
    traced("tasks.test", { owner: ME.id });
    const ok: SpanAttributes<TaskSpanAttributeKey> = { taskId: "t-1", expectedVersion: 1 };
    expect(
      Object.keys(ok).every((key) => (SPAN_ATTRIBUTE_KEYS as ReadonlyArray<string>).includes(key)),
    ).toBe(true);
    expect(title).toBeDefined();
  });
});

const beacon = (body: string, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api/telemetry", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "content-length": String(new TextEncoder().encode(body).length),
      ...headers,
    },
    body,
  });

const error = {
  _tag: "error",
  name: "TypeError",
  source: "/assets/index.js",
  line: 10,
  column: 4,
  path: "/table",
};

describe("beacon route", () => {
  it("logs a decoded event as a structured object", async () => {
    const lines = logged();
    expect(await receiveBeacon(beacon(JSON.stringify(error)))).toBe(204);
    expect(lines()).toEqual([
      {
        event: "browser.error",
        effectStart: {
          name: "TypeError",
          source: "/assets/index.js",
          line: 10,
          column: 4,
          path: "/table",
        },
      },
    ]);
  });

  it.each([
    ["not JSON", "telemetry {"],
    ["an unknown kind", JSON.stringify({ ...error, _tag: "crash" })],
    ["a message", JSON.stringify({ ...error, message: `Cannot read ${TITLE}` })],
    ["a query in the path", JSON.stringify({ ...error, path: "/?q=acme" })],
    ["a free-text name", JSON.stringify({ ...error, name: TITLE })],
    ["two events", JSON.stringify([error, error])],
  ])("refuses %s with 400 and logs nothing", async (_case, body) => {
    const lines = logged();
    expect(await receiveBeacon(beacon(body))).toBe(400);
    expect(lines()).toEqual([]);
  });

  it("judges the size before reading the body", async () => {
    const lines = logged();
    const oversized = beacon(JSON.stringify(error), { "content-length": "4097" });
    expect(await receiveBeacon(oversized)).toBe(413);
    expect(oversized.bodyUsed).toBe(false);
    const unsized = new Request("http://localhost/api/telemetry", { method: "POST", body: "{}" });
    expect(await receiveBeacon(unsized)).toBe(411);
    expect(lines()).toEqual([]);
  });
});

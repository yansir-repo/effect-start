import { afterEach, describe, expect, it, vi } from "vitest";
import { rpcClient } from "../../core/web/rpc-client.ts";
import type { TasksRpcs } from "../../tasks/shared/rpc.ts";
import { SPAN_ATTRIBUTE_KEYS } from "../telemetry.ts";
import { rpcWebHandler } from "./rpc-server.ts";
import { migratedDatabase, testRequestLayer } from "../../core/server/testing/sqlite.ts";

/**
 * The browser's Effect-free RPC client (`src/core/web/rpc-client.ts`) against
 * the real RPC server over HTTP: the wire it hand-speaks is Effect RPC's
 * JSON protocol, so an Effect upgrade that changes the protocol fails here.
 */

const ME = { id: "alice@example.com", kind: "person" } as const;

const serve = () => {
  const db = migratedDatabase();
  db.prepare(
    `INSERT INTO tasks (id, owner, title, due, priority, done, locked, version, created_at)
     VALUES ('t-1', ?, 'Plan', '2026-12-31T00:00:00.000Z', 'low', 0, 0, 3, '2026-01-01T00:00:00.000Z')`,
  ).run(ME.id);
  vi.stubGlobal("fetch", (input: string, init: RequestInit) => {
    const rpc = rpcWebHandler(testRequestLayer(db, ME, SPAN_ATTRIBUTE_KEYS));
    return rpc
      .handler(new Request(new URL(input, "http://localhost"), init))
      .then((response) => response.arrayBuffer().then((body) => [response, body] as const))
      .then(([response, body]) => {
        void rpc.dispose();
        return new Response(body, { status: response.status, headers: response.headers });
      });
  });
  return rpcClient<typeof TasksRpcs>("/api/rpc");
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("rpcClient ↔ RpcServer", () => {
  it("a success is the encoded value", async () => {
    const call = serve();
    const result = await call("ListTasks", { q: "Plan" });
    expect(result._tag).toBe("Success");
    if (result._tag === "Success") {
      expect(result.value.total).toBe(1);
      expect(result.value.tasks[0]).toMatchObject({
        id: "t-1",
        version: 3,
        due: "2026-12-31T00:00:00.000Z",
      });
    }
  });

  it("a typed failure is the encoded error, tag and fields", async () => {
    const call = serve();
    const result = await call("ToggleTask", { id: "t-1", expectedVersion: 1 });
    expect(result).toMatchObject({ _tag: "Failure", error: { _tag: "TaskConflict", id: "t-1" } });
  });

  it("a write's success carries the server row", async () => {
    const call = serve();
    const result = await call("CreateTask", {
      input: { title: "  Ship  ", due: "2026-12-15", priority: "high" },
      commandId: "c-1",
    });
    expect(result).toMatchObject({
      _tag: "Success",
      value: { title: "Ship", due: "2026-12-15T00:00:00.000Z", version: 1 },
    });
  });

  it("a payload the server cannot decode is a defect, not a typed failure", async () => {
    const call = serve();
    const result = await call("CreateTask", {
      input: { title: "   ", due: "2026-12-15", priority: "high" },
      commandId: "c-2",
    });
    expect(result._tag).toBe("Defect");
  });
});

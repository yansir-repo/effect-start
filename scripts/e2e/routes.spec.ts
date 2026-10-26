import { expect, test } from "./fixtures.ts";

/** Server routes outside the RPC, driven as a machine client with the Access headers. */

test("CSV export: header and the user's rows", async ({ request, rows }) => {
  const task = await rows.create("csv");
  const exported = await request.get("/api/export");
  expect(exported.status()).toBe(200);
  const csv = await exported.text();
  expect(csv).toMatch(/^id,title,due,priority,done,locked,createdAt/m);
  expect(csv).toContain(task.title);
});

/** A well-formed beacon (a closed `TelemetryEvent`): the sink answers 204 only for one. */
const BEACON = JSON.stringify({ _tag: "rejection", name: "Error", path: "/" });

test("telemetry: the sink accepts a beacon", async ({ request }) => {
  const response = await request.post("/api/telemetry", {
    headers: { "content-type": "application/json" },
    data: BEACON,
  });
  expect(response.status()).toBe(204);
});

test("telemetry: the sink refuses a body that is not one TelemetryEvent", async ({ request }) => {
  for (const [label, data] of [
    ["not JSON", "telemetry"],
    ["unknown tag", JSON.stringify({ _tag: "debug", name: "Error", path: "/" })],
    [
      "free-text message",
      JSON.stringify({ _tag: "rejection", name: "Error", path: "/", message: "x" }),
    ],
  ] as const) {
    const response = await request.post("/api/telemetry", {
      headers: { "content-type": "application/json" },
      data,
    });
    expect(response.status(), label).toBe(400);
  }
});

/**
 * CSRF is request provenance: a browser-stamped cross-site or foreign-origin
 * write is refused before auth; a machine client (no Origin, no Fetch Metadata,
 * like the setup RPC client) goes on to the Access check.
 */
test("CSRF: cross-site writes 403, same-origin and machine clients pass", async ({ request }) => {
  const write = (headers: Record<string, string>) =>
    request
      .post("/api/telemetry", {
        headers: { "content-type": "application/json", ...headers },
        data: BEACON,
      })
      .then((response) => response.status());
  expect(await write({ origin: "https://evil.example" }), "foreign Origin").toBe(403);
  expect(await write({ "sec-fetch-site": "cross-site" }), "cross-site fetch").toBe(403);
  expect(await write({ "sec-fetch-site": "same-site" }), "same-site, other origin").toBe(403);
  expect(await write({ referer: "https://evil.example/x" }), "foreign Referer").toBe(403);
  expect(await write({ "sec-fetch-site": "same-origin" }), "same-origin").toBe(204);
  expect(await write({}), "machine client").toBe(204);
});

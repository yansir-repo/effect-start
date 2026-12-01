import { createFileRoute } from "@tanstack/react-router";
import { receiveBeacon } from "../../core/server/beacon.ts";

/**
 * Browser telemetry sink (`src/core/server/beacon.ts`). Connect an APM/OTel
 * exporter there; this route only hands it the request.
 */
export const Route = createFileRoute("/api/telemetry")({
  server: {
    handlers: {
      POST: ({ request }) =>
        receiveBeacon(request).then(
          (status) => new Response(null, { status, headers: { "cache-control": "no-store" } }),
        ),
    },
  },
});
